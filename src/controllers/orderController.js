import Order from '../models/Order.js';
import Product from '../models/Product.js';
import Discount from '../models/Discount.js';
import User from '../models/User.js';
import Inventory from '../models/Inventory.js';
import StockMovement from '../models/StockMovement.js';
import Payment from '../models/Payment.js';

// Create a new order
export const createOrder = async (req, res) => {
  try {
    const { items, deliveryAddress, billingAddress, paymentMethod, discountCode, notes } = req.body;
    const customerId = req.user.id;

    // Validate required fields
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Order items are required'
      });
    }

    if (!deliveryAddress || !billingAddress) {
      return res.status(400).json({
        success: false,
        message: 'Delivery and billing addresses are required'
      });
    }

    // Validate and process order items
    const orderItems = [];
    let subtotal = 0;

    for (const item of items) {
      const { productId, variant, quantity } = item;

      // Find the product
      const product = await Product.findById(productId);
      if (!product) {
        return res.status(404).json({
          success: false,
          message: `Product with ID ${productId} not found`
        });
      }

      // Find the specific variant
      const productVariant = product.variants.find(v => 
        v.size === variant.size && 
        v.color.name === variant.color.name &&
        v.sku === variant.sku
      );

      if (!productVariant) {
        return res.status(404).json({
          success: false,
          message: `Product variant not found for ${product.name}`
        });
      }

      // Check stock availability
      if (productVariant.stockQuantity < quantity) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for ${product.name} - ${variant.size} ${variant.color.name}. Available: ${productVariant.stockQuantity}`
        });
      }

      // Calculate pricing
      const unitPrice = productVariant.price.sale || productVariant.price.regular;
      const totalPrice = unitPrice * quantity;

      console.log(`Product: ${product.name}, Variant: ${variant.size} ${variant.color.name}, Unit Price: ${unitPrice}, Quantity: ${quantity}, Total: ${totalPrice}`);

      orderItems.push({
        product: productId,
        variant: {
          size: variant.size,
          color: {
            name: variant.color.name,
            hex: variant.color.hex
          },
          sku: variant.sku
        },
        quantity,
        unitPrice,
        totalPrice
      });

      subtotal += totalPrice;
    }

    console.log(`Total subtotal: ${subtotal}`);

    // Process discount if provided
    let discountAmount = 0;
    let appliedDiscountCode = null;
    if (discountCode) {
      console.log(`Creating order - Validating discount code: ${discountCode}, customerId: ${customerId}, subtotal: ${subtotal}`);
      const discount = await Discount.findValidDiscount(discountCode, customerId, subtotal);
      if (discount) {
        discountAmount = discount.calculateDiscountAmount(subtotal);
        appliedDiscountCode = discount.code;
        console.log(`Discount applied successfully: ${discount.code}, amount: ${discountAmount}`);
      } else {
        console.log(`Discount validation failed for code: ${discountCode}, customerId: ${customerId}, subtotal: ${subtotal}`);
        return res.status(400).json({
          success: false,
          message: 'Invalid or expired discount code'
        });
      }
    }

    // Calculate total amount
    const deliveryCost = 400; // Fixed delivery cost in LKR
    const totalAmount = subtotal + deliveryCost - discountAmount;

    // Create the order
    const order = new Order({
      customer: customerId,
      items: orderItems,
      subtotal,
      deliveryCost,
      discount: {
        code: appliedDiscountCode,
        amount: discountAmount,
        type: appliedDiscountCode ? 'fixed' : 'fixed'
      },
      totalAmount,
      deliveryAddress,
      billingAddress,
      payment: {
        method: paymentMethod || 'cash_on_delivery',
        status: 'pending'
      },
      notes
    });

    // Calculate totals
    order.calculateTotals();

    // Save the order
    await order.save();

    // Create payment record for COD orders
    if (paymentMethod === 'cash_on_delivery' || !paymentMethod) {
      const payment = new Payment({
        order: order._id,
        customer: customerId,
        expectedAmount: totalAmount,
        method: 'cash_on_delivery',
        status: 'pending'
      });
      await payment.save();
      
      // Link payment record to order
      order.paymentRecord = payment._id;
      await order.save();
    }

    // Update product stock and create inventory movements
    for (const item of orderItems) {
      // Find the variant to get its ID
      const product = await Product.findById(item.product);
      const variant = product.variants.find(v => v.sku === item.variant.sku);
      
      if (variant) {
        const previousStock = variant.stockQuantity;
        const newStock = previousStock - item.quantity;

        // Create stock movement record
        const stockMovement = new StockMovement({
          product: item.product,
          variant: variant._id,
          movementType: 'out',
          quantity: -item.quantity,
          previousStock,
          newStock,
          reason: `Order placed - Order #${order.orderNumber}`,
          reference: {
            type: 'order',
            id: order._id,
            number: order.orderNumber
          },
          performedBy: customerId
        });

        await stockMovement.save();

        // Update variant stock
        await Product.updateOne(
          { 
            _id: item.product,
            'variants.sku': item.variant.sku
          },
          { 
            $inc: { 'variants.$.stockQuantity': -item.quantity }
          }
        );

        // Update inventory record
        await Inventory.updateFromMovement(stockMovement);
      }
    }

    // Increment discount usage if used
    if (appliedDiscountCode) {
      const discount = await Discount.findOne({ code: appliedDiscountCode });
      if (discount) {
        await discount.incrementUsage();
      }
    }

    // Populate the order for response
    await order.populate([
      { path: 'customer', select: 'firstName lastName email phone' },
      { path: 'items.product', select: 'name brand images' }
    ]);

    res.status(201).json({
      success: true,
      message: 'Order created successfully',
      data: order
    });

  } catch (error) {
    console.error('Error creating order:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create order',
      error: error.message
    });
  }
};

// Get all orders (Admin only)
export const getAllOrders = async (req, res) => {
  try {
    const {
      status,
      paymentStatus,
      customer,
      deliveryPerson,
      dateFrom,
      dateTo,
      search,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      page = 1,
      limit = 20
    } = req.query;

    const filters = {
      status,
      paymentStatus,
      customer,
      deliveryPerson,
      dateFrom,
      dateTo,
      search,
      sortBy,
      sortOrder,
      page: parseInt(page),
      limit: parseInt(limit)
    };

    const result = await Order.getFilteredOrders(filters);

    res.status(200).json({
      success: true,
      message: 'Orders retrieved successfully',
      data: result.orders,
      pagination: result.pagination
    });

  } catch (error) {
    console.error('Error fetching orders:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch orders',
      error: error.message
    });
  }
};

// Get orders for a specific customer
export const getCustomerOrders = async (req, res) => {
  try {
    const customerId = req.user.id;
    const {
      status,
      paymentStatus,
      dateFrom,
      dateTo,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      page = 1,
      limit = 10
    } = req.query;

    const filters = {
      customer: customerId,
      status,
      paymentStatus,
      dateFrom,
      dateTo,
      sortBy,
      sortOrder,
      page: parseInt(page),
      limit: parseInt(limit)
    };

    const result = await Order.getFilteredOrders(filters);

    res.status(200).json({
      success: true,
      message: 'Customer orders retrieved successfully',
      data: result.orders,
      pagination: result.pagination
    });

  } catch (error) {
    console.error('Error fetching customer orders:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch customer orders',
      error: error.message
    });
  }
};

// Get order by ID
export const getOrderById = async (req, res) => {
  try {
    const { orderId } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    const order = await Order.findById(orderId)
      .populate('customer', 'firstName lastName email phone')
      .populate('items.product', 'name brand images')
      .populate('statusHistory.changedBy', 'firstName lastName');

    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    // Check if user can access this order
    if (userRole !== 'admin' && order.customer._id.toString() !== userId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only view your own orders.'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Order retrieved successfully',
      data: order
    });

  } catch (error) {
    console.error('Error fetching order:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch order',
      error: error.message
    });
  }
};

// Update order status (Admin only)
export const updateOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status, notes } = req.body;
    const adminId = req.user.id;

    const validStatuses = ['pending', 'confirmed', 'assigned', 'out_for_delivery', 'delivered', 'completed', 'cancelled'];
    
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid order status'
      });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    // Handle stock restoration if order is being cancelled
    if (status === 'cancelled' && !['cancelled'].includes(order.status)) {
      // Restore product stock and create inventory movements
      for (const item of order.items) {
        // Find the variant to get its ID
        const product = await Product.findById(item.product);
        const variant = product.variants.find(v => v.sku === item.variant.sku);
        
        if (variant) {
          const previousStock = variant.stockQuantity;
          const newStock = previousStock + item.quantity;

          // Create stock movement record
          const stockMovement = new StockMovement({
            product: item.product,
            variant: variant._id,
            movementType: 'restoration',
            quantity: item.quantity,
            previousStock,
            newStock,
            reason: `Order cancelled by admin - Order #${order.orderNumber}`,
            reference: {
              type: 'order',
              id: order._id,
              number: order.orderNumber
            },
            performedBy: adminId
          });

          await stockMovement.save();

          // Update variant stock
          await Product.updateOne(
            { 
              _id: item.product,
              'variants.sku': item.variant.sku
            },
            { 
              $inc: { 'variants.$.stockQuantity': item.quantity }
            }
          );

          // Update inventory record
          await Inventory.updateFromMovement(stockMovement);
        }
      }
    }

    // Update order status
    order.updateStatus(status, adminId, notes);
    await order.save();

    // Populate the updated order
    await order.populate([
      { path: 'customer', select: 'firstName lastName email phone' },
      { path: 'deliveryPerson', select: 'firstName lastName email phone' },
      { path: 'items.product', select: 'name brand images' },
      { path: 'statusHistory.changedBy', select: 'firstName lastName' }
    ]);

    res.status(200).json({
      success: true,
      message: 'Order status updated successfully',
      data: order
    });

  } catch (error) {
    console.error('Error updating order status:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update order status',
      error: error.message
    });
  }
};

// Update order shipping details (Admin only)
export const updateOrderShipping = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { trackingNumber, deliveryPartner, estimatedDeliveryDate } = req.body;

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    // Update shipping details
    if (trackingNumber) order.shipping.trackingNumber = trackingNumber;
    if (deliveryPartner) order.shipping.deliveryPartner = deliveryPartner;
    if (estimatedDeliveryDate) order.shipping.estimatedDeliveryDate = new Date(estimatedDeliveryDate);

    await order.save();

    // Populate the updated order
    await order.populate([
      { path: 'customer', select: 'firstName lastName email phone' },
      { path: 'items.product', select: 'name brand images' }
    ]);

    res.status(200).json({
      success: true,
      message: 'Order shipping details updated successfully',
      data: order
    });

  } catch (error) {
    console.error('Error updating order shipping:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update order shipping details',
      error: error.message
    });
  }
};

// Update order payment status (Admin only)
export const updateOrderPayment = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { paymentStatus, transactionId } = req.body;

    const validPaymentStatuses = ['pending', 'paid', 'failed', 'refunded', 'partially_refunded'];
    
    if (!validPaymentStatuses.includes(paymentStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid payment status'
      });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    // Update payment details
    order.payment.status = paymentStatus;
    if (transactionId) order.payment.transactionId = transactionId;
    if (paymentStatus === 'paid') {
      order.payment.paidAt = new Date();
    }

    await order.save();

    // Populate the updated order
    await order.populate([
      { path: 'customer', select: 'firstName lastName email phone' },
      { path: 'items.product', select: 'name brand images' }
    ]);

    res.status(200).json({
      success: true,
      message: 'Order payment status updated successfully',
      data: order
    });

  } catch (error) {
    console.error('Error updating order payment:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update order payment status',
      error: error.message
    });
  }
};

// Update delivery address (Customer only, before processing)
export const updateDeliveryAddress = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { deliveryAddress } = req.body;
    const customerId = req.user.id;

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    // Check if user owns this order
    if (order.customer.toString() !== customerId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only update your own orders.'
      });
    }

    // Check if order is still in pending or confirmed status
    if (!['pending', 'confirmed'].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: 'Cannot update delivery address. Order is already being processed.'
      });
    }

    // Update delivery address
    order.deliveryAddress = deliveryAddress;
    await order.save();

    // Populate the updated order
    await order.populate([
      { path: 'customer', select: 'firstName lastName email phone' },
      { path: 'items.product', select: 'name brand images' }
    ]);

    res.status(200).json({
      success: true,
      message: 'Delivery address updated successfully',
      data: order
    });

  } catch (error) {
    console.error('Error updating delivery address:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update delivery address',
      error: error.message
    });
  }
};

// Cancel order (Customer only, before processing)
export const cancelOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { reason } = req.body;
    const customerId = req.user.id;

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    // Check if user owns this order
    if (order.customer.toString() !== customerId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only cancel your own orders.'
      });
    }

    // Check if order can be cancelled
    if (!['pending', 'confirmed'].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: 'Cannot cancel order. Order is already being processed.'
      });
    }

    // Restore product stock and create inventory movements
    for (const item of order.items) {
      // Find the variant to get its ID
      const product = await Product.findById(item.product);
      const variant = product.variants.find(v => v.sku === item.variant.sku);
      
      if (variant) {
        const previousStock = variant.stockQuantity;
        const newStock = previousStock + item.quantity;

        // Create stock movement record
        const stockMovement = new StockMovement({
          product: item.product,
          variant: variant._id,
          movementType: 'restoration',
          quantity: item.quantity,
          previousStock,
          newStock,
          reason: `Order cancelled - Order #${order.orderNumber}`,
          reference: {
            type: 'order',
            id: order._id,
            number: order.orderNumber
          },
          performedBy: customerId
        });

        await stockMovement.save();

        // Update variant stock
        await Product.updateOne(
          { 
            _id: item.product,
            'variants.sku': item.variant.sku
          },
          { 
            $inc: { 'variants.$.stockQuantity': item.quantity }
          }
        );

        // Update inventory record
        await Inventory.updateFromMovement(stockMovement);
      }
    }

    // Update order status
    order.updateStatus('cancelled', customerId, reason || 'Order cancelled by customer');
    await order.save();

    // Populate the updated order
    await order.populate([
      { path: 'customer', select: 'firstName lastName email phone' },
      { path: 'items.product', select: 'name brand images' }
    ]);

    res.status(200).json({
      success: true,
      message: 'Order cancelled successfully',
      data: order
    });

  } catch (error) {
    console.error('Error cancelling order:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to cancel order',
      error: error.message
    });
  }
};

// Get order statistics (Admin only)
export const getOrderStats = async (req, res) => {
  try {
    const { dateFrom, dateTo } = req.query;

    const stats = await Order.getOrderStats(dateFrom, dateTo);

    res.status(200).json({
      success: true,
      message: 'Order statistics retrieved successfully',
      data: stats
    });

  } catch (error) {
    console.error('Error fetching order statistics:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch order statistics',
      error: error.message
    });
  }
};

// Validate discount code
export const validateDiscountCode = async (req, res) => {
  try {
    const { code, orderAmount } = req.body;
    const customerId = req.user.id;

    console.log(`Validating discount code: ${code}, orderAmount: ${orderAmount}, customerId: ${customerId}`);

    if (!code || !orderAmount) {
      return res.status(400).json({
        success: false,
        message: 'Discount code and order amount are required'
      });
    }

    const discount = await Discount.findValidDiscount(code, customerId, orderAmount);
    
    if (!discount) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired discount code'
      });
    }

    const discountAmount = discount.calculateDiscountAmount(orderAmount);

    res.status(200).json({
      success: true,
      message: 'Discount code is valid',
      data: {
        code: discount.code,
        name: discount.name,
        type: discount.type,
        value: discount.value,
        discountAmount,
        displayValue: discount.displayValue
      }
    });

  } catch (error) {
    console.error('Error validating discount code:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to validate discount code',
      error: error.message
    });
  }
};

// Update order (Admin only) - Generic update for multiple fields
export const updateOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const updateData = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    // Find the order
    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }

    // Check permissions - only admin or order owner can update
    if (userRole !== 'admin' && order.customer.toString() !== userId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only update your own orders.'
      });
    }

    // Validate status if being updated
    if (updateData.status) {
      const validStatuses = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'completed', 'cancelled'];
      if (!validStatuses.includes(updateData.status)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid order status'
        });
      }
    }

    // Update the order
    const updatedOrder = await Order.findByIdAndUpdate(
      orderId,
      updateData,
      { new: true, runValidators: true }
    ).populate([
      { path: 'customer', select: 'firstName lastName email phone' },
      { path: 'items.product', select: 'name brand images' }
    ]);

    res.status(200).json({
      success: true,
      message: 'Order updated successfully',
      data: updatedOrder
    });

  } catch (error) {
    console.error('Error updating order:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update order',
      error: error.message
    });
  }
};

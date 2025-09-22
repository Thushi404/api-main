import { body, param, query, validationResult } from 'express-validator';

// Validation middleware
export const validateRequest = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array()
    });
  }
  next();
};

// Create order validation
export const validateCreateOrder = [
  body('items')
    .isArray({ min: 1 })
    .withMessage('Order must contain at least one item'),
  
  body('items.*.productId')
    .isMongoId()
    .withMessage('Invalid product ID'),
  
  body('items.*.variant.size')
    .notEmpty()
    .withMessage('Product size is required'),
  
  body('items.*.variant.color.name')
    .notEmpty()
    .withMessage('Product color name is required'),
  
  body('items.*.variant.sku')
    .notEmpty()
    .withMessage('Product SKU is required'),
  
  body('items.*.quantity')
    .isInt({ min: 1 })
    .withMessage('Quantity must be a positive integer'),
  
  body('deliveryAddress.street')
    .notEmpty()
    .withMessage('Delivery street address is required'),
  
  body('deliveryAddress.city')
    .notEmpty()
    .withMessage('Delivery city is required'),
  
  body('deliveryAddress.state')
    .notEmpty()
    .withMessage('Delivery state is required'),
  
  body('deliveryAddress.zipCode')
    .notEmpty()
    .withMessage('Delivery zip code is required'),
  
  body('deliveryAddress.phone')
    .notEmpty()
    .withMessage('Delivery phone number is required'),
  
  body('billingAddress.street')
    .notEmpty()
    .withMessage('Billing street address is required'),
  
  body('billingAddress.city')
    .notEmpty()
    .withMessage('Billing city is required'),
  
  body('billingAddress.state')
    .notEmpty()
    .withMessage('Billing state is required'),
  
  body('billingAddress.zipCode')
    .notEmpty()
    .withMessage('Billing zip code is required'),
  
  body('paymentMethod')
    .optional()
    .isIn(['cash_on_delivery', 'credit_card', 'debit_card', 'bank_transfer', 'digital_wallet'])
    .withMessage('Invalid payment method'),
  
  body('discountCode')
    .optional()
    .isString()
    .withMessage('Discount code must be a string'),
  
  body('notes')
    .optional()
    .isString()
    .isLength({ max: 500 })
    .withMessage('Notes cannot exceed 500 characters'),
  
  validateRequest
];

// Update order status validation
export const validateUpdateOrderStatus = [
  param('orderId')
    .isMongoId()
    .withMessage('Invalid order ID'),
  
  body('status')
    .isIn(['pending', 'confirmed', 'processing', 'hand_over_to_delivery_partner', 'delivered', 'completed', 'cancelled'])
    .withMessage('Invalid order status'),
  
  body('notes')
    .optional()
    .isString()
    .isLength({ max: 500 })
    .withMessage('Notes cannot exceed 500 characters'),
  
  validateRequest
];

// Update shipping details validation
export const validateUpdateShipping = [
  param('orderId')
    .isMongoId()
    .withMessage('Invalid order ID'),
  
  body('trackingNumber')
    .optional()
    .isString()
    .withMessage('Tracking number must be a string'),
  
  body('deliveryPartner')
    .optional()
    .isString()
    .withMessage('Delivery partner must be a string'),
  
  body('estimatedDeliveryDate')
    .optional()
    .isISO8601()
    .withMessage('Invalid delivery date format'),
  
  validateRequest
];

// Update payment status validation
export const validateUpdatePayment = [
  param('orderId')
    .isMongoId()
    .withMessage('Invalid order ID'),
  
  body('paymentStatus')
    .isIn(['pending', 'paid', 'failed', 'refunded', 'partially_refunded'])
    .withMessage('Invalid payment status'),
  
  body('transactionId')
    .optional()
    .isString()
    .withMessage('Transaction ID must be a string'),
  
  validateRequest
];

// Update delivery address validation
export const validateUpdateDeliveryAddress = [
  param('orderId')
    .isMongoId()
    .withMessage('Invalid order ID'),
  
  body('deliveryAddress.street')
    .notEmpty()
    .withMessage('Delivery street address is required'),
  
  body('deliveryAddress.city')
    .notEmpty()
    .withMessage('Delivery city is required'),
  
  body('deliveryAddress.state')
    .notEmpty()
    .withMessage('Delivery state is required'),
  
  body('deliveryAddress.zipCode')
    .notEmpty()
    .withMessage('Delivery zip code is required'),
  
  body('deliveryAddress.phone')
    .notEmpty()
    .withMessage('Delivery phone number is required'),
  
  validateRequest
];

// Cancel order validation
export const validateCancelOrder = [
  param('orderId')
    .isMongoId()
    .withMessage('Invalid order ID'),
  
  body('reason')
    .optional()
    .isString()
    .isLength({ max: 500 })
    .withMessage('Reason cannot exceed 500 characters'),
  
  validateRequest
];

// Validate discount code
export const validateDiscountCode = [
  body('code')
    .notEmpty()
    .withMessage('Discount code is required'),
  
  body('orderAmount')
    .isFloat({ min: 0 })
    .withMessage('Order amount must be a positive number'),
  
  validateRequest
];

// Query validation for order filters
export const validateOrderFilters = [
  query('status')
    .optional()
    .isIn(['pending', 'confirmed', 'processing', 'hand_over_to_delivery_partner', 'delivered', 'completed', 'cancelled'])
    .withMessage('Invalid order status filter'),
  
  query('paymentStatus')
    .optional()
    .isIn(['pending', 'paid', 'failed', 'refunded', 'partially_refunded'])
    .withMessage('Invalid payment status filter'),
  
  query('customer')
    .optional()
    .isMongoId()
    .withMessage('Invalid customer ID filter'),
  
  query('dateFrom')
    .optional()
    .isISO8601()
    .withMessage('Invalid date from format'),
  
  query('dateTo')
    .optional()
    .isISO8601()
    .withMessage('Invalid date to format'),
  
  query('sortBy')
    .optional()
    .isIn(['createdAt', 'updatedAt', 'totalAmount', 'status'])
    .withMessage('Invalid sort field'),
  
  query('sortOrder')
    .optional()
    .isIn(['asc', 'desc'])
    .withMessage('Invalid sort order'),
  
  query('page')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Page must be a positive integer'),
  
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be between 1 and 100'),
  
  validateRequest
];

// Order ID validation
export const validateOrderId = [
  param('orderId')
    .isMongoId()
    .withMessage('Invalid order ID'),
  
  validateRequest
];

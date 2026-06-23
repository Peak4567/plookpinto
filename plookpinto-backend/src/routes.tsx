import { Router } from 'express';
import { checkUserLevel, forgotPassword, getCurrentUser, login, register } from './controllers/authController.js';
import { addProduct, getPopularProducts, searchProducts } from './controllers/productController.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/forgot-password', forgotPassword);
router.get('/popular-products', getPopularProducts);
router.get('/users/:username', checkUserLevel);

router.get('/current-user', getCurrentUser);
router.post('/products', addProduct);
router.get('/search-products', searchProducts);

export default router;
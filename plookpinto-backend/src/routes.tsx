import { Router } from 'express';
import { checkUserLevel, forgotPassword, getCurrentUser, login, register } from './controllers/authController.js';
import { addProduct, getPopularProducts, searchProducts } from './controllers/productController.js';
import { addHomeBanner, deleteHomeBanner, getHomeBanners, getSystemSettings, updateSystemSettings, upload } from './controllers/settingsController.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/forgot-password', forgotPassword);
router.get('/popular-products', getPopularProducts);
router.get('/users/:username', checkUserLevel);

router.get('/current-user', getCurrentUser);
router.post('/products', addProduct);
router.get('/search-products', searchProducts);

router.get('/system-settings', getSystemSettings);
router.put('/system-settings', updateSystemSettings);
router.get('/home-banners', getHomeBanners);

router.post('/home-banners', upload.single('image'), addHomeBanner);
router.delete('/home-banners/:id', deleteHomeBanner);

export default router;
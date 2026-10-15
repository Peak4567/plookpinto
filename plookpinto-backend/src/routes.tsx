import { Router } from 'express';
import { checkUserLevel, deleteUser, forgotPassword, getAllUsers, getCurrentUser, login, register, socialLogin, updateUser, updateUserAvatar } from './controllers/authController.js';
import {
  escalateChat,
  getAllConversations,
  getConversationMessages,
  getMessages,
  resolveAdminChat,
  sendAdminMessage,
  sendMessage,
  startAdminChatWithUser,
  switchToAI,
} from './controllers/chatController.js';
import { createOrder, getAllOrders, getMyOrders, getOrderById, payOrder, updateOrderStatus } from './controllers/orderController.js';
import { addProduct, deleteProduct, getAllProductsAdmin, getMyProducts, getPopularProducts, getProductDetail, searchProducts, togglePromoted, updateProduct, updateProductStatus } from './controllers/productController.js';
import { createPromo, deletePromo, getActivePromos, getAllPromos, updatePromo, validatePromo } from './controllers/promoController.js';
import { addHomeBanner, deleteHomeBanner, getHomeBanners, getSystemSettings, toggleBannerActive, updateSystemSettings, upload } from './controllers/settingsController.js';
import {
  addShopMember, addShopVideo, applyForShop, deleteShopMember, deleteShopVideo,
  followShop, getAllShopRequests, getMyShop, getShopFollowers, getShopMembers,
  getShopVideos, removeFollower, updateMyShop, updateShopRequest,
} from './controllers/shopController.js';
import {
  createNotification,
  deleteNotification,
  getAllNotificationsAdmin,
  getMyNotifications,
  getUnreadCount,
  markAllAsRead,
  markNotificationAsRead,
  updateNotification,
} from './controllers/notificationController.js';
import { createTicket, getAllTickets, getMyTickets, updateTicket } from './controllers/ticketController.js';
import { adminAdjustWallet, getWallet, topUpWallet } from './controllers/walletController.js';

const router = Router();

router.post('/register', register);
router.post('/login', login);
router.post('/forgot-password', forgotPassword);
router.post('/auth/social-login', socialLogin);
router.post('/auth/google', (req, res) => { req.body.provider = 'google'; socialLogin(req, res); });
router.post('/auth/facebook', (req, res) => { req.body.provider = 'facebook'; socialLogin(req, res); });
router.get('/popular-products', getPopularProducts);
router.get('/users/:username', checkUserLevel);
router.put('/users/:id', updateUser);
router.post('/users/:id/avatar', upload.single('image'), updateUserAvatar);

router.get('/admin/users', getAllUsers);
router.put('/admin/users/:id', updateUser);
router.post('/admin/users/:id/avatar', upload.single('image'), updateUserAvatar);
router.delete('/admin/users/:id', deleteUser);

router.get('/current-user', getCurrentUser);
router.post('/products', upload.single('image'), addProduct);
router.put('/products/:id', upload.single('image'), updateProduct);
router.delete('/products/:id', deleteProduct);
router.get('/products/mine/:username', getMyProducts);
router.get('/products/:id', getProductDetail);
router.get('/search-products', searchProducts);

router.get('/admin/products', getAllProductsAdmin);
router.patch('/admin/products/:id/status', updateProductStatus);
router.patch('/admin/products/:id/promote', togglePromoted);

router.post('/shops', upload.fields([{ name: 'id_card', maxCount: 1 }, { name: 'farmer_registration', maxCount: 1 }, { name: 'selfie', maxCount: 1 }]), applyForShop);
router.get('/shops/mine/:userId', getMyShop);
router.put('/shops/mine/:userId', updateMyShop);
router.get('/admin/shop-requests', getAllShopRequests);
router.patch('/admin/shop-requests/:id', updateShopRequest);

router.get('/shops/:shopId/members', getShopMembers);
router.post('/shops/:shopId/members', addShopMember);
router.delete('/shops/:shopId/members/:memberId', deleteShopMember);

router.get('/shops/:shopId/followers', getShopFollowers);
router.post('/shops/:shopId/follow', followShop);
router.delete('/shops/:shopId/followers/:userId', removeFollower);

router.get('/shops/:shopId/videos', getShopVideos);
router.post('/shops/:shopId/videos', upload.single('video'), addShopVideo);
router.delete('/shops/:shopId/videos/:videoId', deleteShopVideo);

router.post('/tickets', createTicket);
router.get('/tickets/mine/:userId', getMyTickets);
router.get('/admin/tickets', getAllTickets);
router.patch('/admin/tickets/:id', updateTicket);

router.get('/wallet/:userId', getWallet);
router.post('/wallet/:userId/topup', topUpWallet);
router.post('/admin/wallet/:userId/adjust', adminAdjustWallet);

router.get('/promo-codes/active', getActivePromos);
router.post('/promo-codes/validate', validatePromo);
router.get('/admin/promo-codes', getAllPromos);
router.post('/admin/promo-codes', createPromo);
router.put('/admin/promo-codes/:id', updatePromo);
router.delete('/admin/promo-codes/:id', deletePromo);

router.post('/orders', createOrder);
router.post('/orders/:id/pay', payOrder);
router.get('/orders/mine/:userId', getMyOrders);
router.get('/orders/:id', getOrderById);
router.get('/admin/orders', getAllOrders);
router.patch('/admin/orders/:id', updateOrderStatus);

router.get('/chat/:userId', getMessages);
router.post('/chat/:userId', sendMessage);
router.post('/chat/:userId/escalate', escalateChat);
router.post('/chat/:userId/switch-ai', switchToAI);
router.get('/admin/chats', getAllConversations);
router.get('/admin/chats/:conversationId/messages', getConversationMessages);
router.post('/admin/chats/:conversationId/messages', sendAdminMessage);
router.post('/admin/chats/start/:userId', startAdminChatWithUser);
router.post('/admin/chats/:conversationId/resolve', resolveAdminChat);

router.get('/system-settings', getSystemSettings);
router.put('/system-settings', updateSystemSettings);
router.get('/home-banners', getHomeBanners);

router.post('/home-banners', upload.single('image'), addHomeBanner);
router.delete('/home-banners/:id', deleteHomeBanner);
router.patch('/home-banners/:id/toggle', toggleBannerActive);

// Notification Routes (User & Admin)
router.get('/notifications/mine/:userId', getMyNotifications);
router.get('/notifications/unread-count/:userId', getUnreadCount);
router.post('/notifications/:id/read', markNotificationAsRead);
router.post('/notifications/read-all', markAllAsRead);

router.get('/admin/notifications', getAllNotificationsAdmin);
router.post('/admin/notifications', createNotification);
router.put('/admin/notifications/:id', updateNotification);
router.delete('/admin/notifications/:id', deleteNotification);

export default router;

import { Router } from "express";
import { googleLogin } from "../controllers/auth.controller.js";
import {
  register,
  login,
  logout,
  addToHistory,
  getUserHistory,
  getUserProfile,
  updateUserProfile,
  changePassword,
} from "../controllers/user.controller.js";
import { requireAuth } from "../middleware/requireAuth.js";

const router = Router();

// Public auth routes
router.post("/login", login);
router.post("/register", register);
router.post("/google-login", googleLogin);

// Protected account & activity routes (Authorization: Bearer <token>)
router.post("/logout", requireAuth, logout);
router.post("/add_to_activity", requireAuth, addToHistory);
router.get("/get_all_activity", requireAuth, getUserHistory);
router.get("/get_user_profile", requireAuth, getUserProfile);
router.put("/update_user_profile", requireAuth, updateUserProfile);
router.put("/change_password", requireAuth, changePassword);

export default router;

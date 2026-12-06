import express from "express";
import { logout, me, microsoftSignIn, startDemo } from "../controllers/authController";

const router = express.Router();

router.get("/me", me);
router.post("/microsoft", microsoftSignIn);
router.post("/demo", startDemo);
router.post("/logout", logout);

export default router;

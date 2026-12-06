import express from "express";
import { getUserById } from "../controllers/userController";

// Mounted behind requireAuth in app.ts. Accounts are created only by signing
// in (POST /api/auth/microsoft or /api/auth/demo), never by a raw POST here,
// and there is deliberately no "list all users" route: it would expose every
// user's email address.
const router = express.Router();

router.get("/:id", getUserById);

export default router;

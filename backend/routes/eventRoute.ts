import express from "express";
import {
  getAllEvents,
  getEventById,
  createEvent,
} from "../controllers/eventController";
import {
  saveAvailability,
  getAvailability,
  confirmTime,
} from "../controllers/availabilityController";

const router = express.Router();

router.get("/", getAllEvents);
router.post("/", createEvent);

// Sub-resources are registered before "/:id" so the more specific paths are
// matched first.
router.put("/:id/availability", saveAvailability);
router.get("/:id/availability", getAvailability);
router.post("/:id/confirm", confirmTime);

router.get("/:id", getEventById);

export default router;

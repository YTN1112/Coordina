import mongoose from "mongoose";
const eventTimeSchema = new mongoose.Schema(
    {
        startAt: { type: Date, required: true },
        endAt: { type: Date, required: true },
        expiresAt: { type: Date } // demo events only; see the TTL index below
    }
);

// Times confirmed on demo events delete themselves once `expiresAt` passes (TTL index).
eventTimeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export default mongoose.model("Eventtime", eventTimeSchema);
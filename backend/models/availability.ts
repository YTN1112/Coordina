import mongoose from "mongoose";

// One document per user per event. Each list holds slot keys
// (`YYYY-MM-DDTHH:mm`, wall-clock time in the event's timezone); a key appears
// in at most one of the two lists. A slot in neither list means "not available".
const availabilitySchema = new mongoose.Schema(
    {
        eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        optimal: { type: [String], default: [] },
        couldWork: { type: [String], default: [] },
        expiresAt: { type: Date }, // demo events only; see the TTL index below
    },
    { timestamps: true }
);

// Availability on demo events deletes itself once `expiresAt` passes (TTL index).
availabilitySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

availabilitySchema.index({ eventId: 1, userId: 1 }, { unique: true });

export default mongoose.model("Availability", availabilitySchema);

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
    },
    { timestamps: true }
);

availabilitySchema.index({ eventId: 1, userId: 1 }, { unique: true });

export default mongoose.model("Availability", availabilitySchema);

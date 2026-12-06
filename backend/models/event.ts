import mongoose from "mongoose";

const eventSchema = new mongoose.Schema(
    {
        name: { type: String, required: true },
        eventLink: { type: String },
        // Set only once the organizer confirms a time. Older events always have one.
        eventtimeid: { type: mongoose.Schema.Types.ObjectId, ref: 'Eventtime' },
        status: { type: String, enum: ["proposed", "scheduled", "ongoing", "past"], default: "proposed" },
        organizerid: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true},
        participantsid: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
        date: { type: Date },
        description: { type: String },
        location: { type: String },

        // Scheduling fields (see docs/availability-design.md). Optional at the
        // schema level so events created before the availability feature stay
        // valid; POST /api/events requires them for new events.
        dates: { type: [String], default: undefined }, // YYYY-MM-DD, ascending
        dayStartMinutes: { type: Number, min: 0, max: 1439 },
        dayEndMinutes: { type: Number, min: 1, max: 1440 },
        slotMinutes: { type: Number, enum: [15, 30, 60], default: 30 },
        timezone: { type: String }, // IANA name, e.g. America/Los_Angeles

        expiresAt: { type: Date }, // demo events only; see the TTL index below
    },
    { timestamps: true }
);

// Demo events delete themselves once `expiresAt` passes (MongoDB TTL index).
eventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("Event", eventSchema);

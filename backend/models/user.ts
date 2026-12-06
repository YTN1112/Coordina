import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    microsoftId: { type: String, unique: true, sparse: true }, // Microsoft SSO identifier
    name: { type: String, required: true },
    userEmail: { type: String, required: true, unique: true },
    userName: { type: String, required: true, unique: true },
    numEvents: { type: Number, default: 0 },
    role: { type: String, enum: ["organizer", "participant"], default: "participant" },
    isGuest: { type: Boolean, default: false }, // no Microsoft account
    // "demo": Try the demo (sandbox, deleted after 24h); "invite": answered an invite link by name
    guestKind: { type: String, enum: ["demo", "invite"] },
    expiresAt: { type: Date }, // demo guests (and guests on demo events); see the TTL index below
  },
  { timestamps: true }
);

// Guests delete themselves: MongoDB's TTL monitor removes a document once
// `expiresAt` has passed (it checks about once a minute). Real users have no
// expiresAt and are never deleted.
userSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("User", userSchema);
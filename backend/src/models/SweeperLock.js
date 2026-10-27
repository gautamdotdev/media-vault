import mongoose from "mongoose";

const sweeperLockSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    owner: { type: String, default: null },
    lockedUntil: { type: Date, required: true },
    lastRunAt: { type: Date, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

export const SweeperLock = mongoose.model("SweeperLock", sweeperLockSchema);

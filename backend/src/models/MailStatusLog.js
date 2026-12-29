import mongoose from "mongoose";

const mailStatusLogSchema = new mongoose.Schema(
  {
    mailId: { type: String, required: true, index: true },
    providerMessageId: { type: String, default: null, index: true },
    status: { type: String, default: null },
    eventType: { type: String, default: null },
    source: { type: String, enum: ["send", "sse", "poll", "error"], default: "poll" },
    payload: { type: mongoose.Schema.Types.Mixed, default: null },
    observedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, bufferCommands: false },
);

mailStatusLogSchema.index({ mailId: 1, observedAt: 1 });

export const MailStatusLog = mongoose.model("MailStatusLog", mailStatusLogSchema);

import mongoose from "mongoose";

const mailEventSchema = new mongoose.Schema(
  {
    type: { type: String, default: null },
    status: { type: String, default: null },
    payload: { type: mongoose.Schema.Types.Mixed, default: null },
    observedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const mailOutboxSchema = new mongoose.Schema(
  {
    messageId: { type: String, required: true, unique: true, index: true },
    providerMessageId: { type: String, default: null, index: true },
    to: { type: String, required: true },
    from: { type: String, default: null },
    subject: { type: String, required: true },
    text: { type: String, default: "" },
    html: { type: String, default: "" },
    status: {
      type: String,
      enum: ["queued", "sending", "sent", "failed", "suppressed"],
      default: "queued",
      index: true,
    },
    providerStatus: { type: String, default: null },
    providerSender: { type: String, default: null },
    error: { type: String, default: null },
    events: { type: [mailEventSchema], default: [] },
    attempts: { type: Number, default: 0 },
    lastCheckedAt: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    metadata: { type: Object, default: null },
  },
  { timestamps: true, bufferCommands: false },
);

mailOutboxSchema.index({ createdAt: -1 });

export const MailOutbox = mongoose.model("MailOutbox", mailOutboxSchema);

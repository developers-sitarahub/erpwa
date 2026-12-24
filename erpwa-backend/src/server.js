// Server entry point — restarted 2026-03-12
import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import http from "http";
import multer from "multer";
import "./cron/templateStatus.cron.js";
import "./cron/subscriptionExpiry.cron.js";
import prisma from "./prisma.js";
import { processWhatsappQueue } from "./workers/whatsapp.worker.js";
import authRoutes from "./routes/auth.routes.js";
import onboardingRoutes from "./routes/onboarding.routes.js";
import vendorWhatsappRoutes from "./routes/vendorWhatsapp.route.js";
import vendorWhatsappMessageRoutes from "./routes/vendorWhatsappMessage.route.js";
import whatsappWebhookRoutes from "./routes/whatsappWebhook.route.js";
import whatsappTestRoutes from "./routes/whatsappTest.route.js";
import vendorTemplateRoutes from "./routes/vendorTemplate.route.js";
import vendorWhatsappTemplateSendRoutes from "./routes/vendorWhatsappTemplateSend.route.js";
import workflowRoutes from "./routes/workflow.routes.js";
import { getChatbotLimits } from "./controllers/workflow.controller.js";
import { authenticate } from "./middleware/auth.middleware.js";
import inboxRoutes from "./routes/inbox.route.js";
import categoryRoutes from "./routes/category.routes.js";
import leadRoutes from "./routes/lead.routes.js";
import leadManagementRoutes from "./routes/leadManagement.routes.js";
import galleryRoutes from "./routes/gallery.routes.js";
import campaignRoutes from "./routes/campaign.routes.js";
import recipientRoutes from "./routes/recipient.routes.js";
import { initSocket } from "./socket.js";
import userRoutes from "./routes/user.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import testUploadRoute from "./routes/testUpload.route.js";
import WhatsappNumberCheckRoute from "./routes/whatsappNumberCheck.route.js";
// import webhookLogsRoutes from "./routes/webhookLogs.route.js";
import activityLogsRoutes from "./routes/activityLogs.route.js";
import whatsappFlowsRoutes from "./routes/whatsappFlows.route.js";
import superAdminRoutes from "./routes/superAdmin.routes.js";
import whatsappAnalyticsRoutes from "./routes/analytics.route.js";
import subscriptionRoutes from "./routes/subscription.routes.js";
import contactRoutes from "./routes/contact.routes.js";


const app = express();
app.set("trust proxy", 1);
/* ================= MIDDLEWARE ================= */
const keepRawBody = (req, res, buf) => {
  req.rawBody = buf;
};
// WhatsApp chat history webhooks are far larger than the 100kb default
app.use("/webhook", express.json({ limit: "10mb", verify: keepRawBody }));
app.use(express.json({ verify: keepRawBody }));
app.use(cookieParser());

const allowedOrigins = process.env.FRONTEND_URL
  ? process.env.FRONTEND_URL.split(",").map((o) => o.trim())
  : [];

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  }),
);

app.set("etag", false);

/* ================= ROUTES ================= */
app.get("/ping", (req, res) => res.send("pong"));

app.use("/api/auth", authRoutes);
app.use("/api/onboarding", onboardingRoutes);
app.use("/api/users", userRoutes);
app.use("/api/whatsapp-test", whatsappTestRoutes);
app.use("/api/vendor", vendorWhatsappRoutes);
app.use("/api/vendor/whatsapp", vendorWhatsappMessageRoutes);
app.use("/api/vendor/templates", vendorTemplateRoutes);
app.use("/api/vendor/whatsapp/template", vendorWhatsappTemplateSendRoutes);
// Register /limits BEFORE the router to prevent /:id from catching it
app.get("/api/workflow/limits", authenticate, getChatbotLimits);
app.use("/api/workflow", workflowRoutes);
app.use("/api/inbox", inboxRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/leads", leadRoutes);
app.use("/api/leads-management", leadManagementRoutes);
app.use("/api/gallery", galleryRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/campaign", campaignRoutes);
app.use("/api/recipients", recipientRoutes);
// app.use("/api/webhook-logs", webhookLogsRoutes);
app.use("/api/activity-logs", activityLogsRoutes);
app.use("/webhook", whatsappWebhookRoutes);
app.use("/test", testUploadRoute);
app.use("/api/whatsapp", WhatsappNumberCheckRoute);
app.use("/api/whatsapp/flows", whatsappFlowsRoutes);
app.use("/api/super-admin", superAdminRoutes);
app.use("/api/analytics/whatsapp", whatsappAnalyticsRoutes);
app.use("/api/subscription", subscriptionRoutes);
app.use("/api/contact", contactRoutes);



/* ================= ERROR HANDLING ================= */
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({
        message: "File too large",
        error: "Maximum file size limit is 100MB.",
      });
    }
    return res
      .status(400)
      .json({ message: "Upload Error", error: err.message });
  }

  if (err) {
    console.error("❌ Global Error:", err);
    return res.status(500).json({
      message: "Internal Server Error",
      error: err.message || "Unknown error occurred",
    });
  }

  next();
});

/* ================= SERVER START ================= */
const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    console.log("✅ Database connected successfully");
  } catch (error) {
    console.error("❌ Database connection failed");
    console.error(error);
  }

  // Start WhatsApp campaign workers
  // Start WhatsApp campaign worker
  processWhatsappQueue().catch((err) => {
    console.error("❌ WhatsApp worker crashed:", err);
  });

  const server = http.createServer(app);
  initSocket(server);

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀 Backend + WebSocket running on port ${PORT}`);
  });
}

startServer();

import { Router } from "express";
import { body, params } from "@/middlewares";
import { InboxController } from "./controller";
import { answerBody, suggestionParams } from "./dto";
import { inboxService } from "./service";

export const inboxRoutes = () => {
  const controller = new InboxController(inboxService);
  const router = Router();
  router.get("/events", controller.events);
  router.post("/suggestions/:id/answer", params(suggestionParams), body(answerBody, { maxBytes: 200, invalid: "Answer done or dismissed." }), controller.answer);
  router.post("/projects/:id/example-signal", params(suggestionParams), controller.example);
  return router;
};

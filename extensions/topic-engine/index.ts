import cron from "node-cron";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import { TOPIC_TEMPLATES } from "./src/templates.js";

const TG_GROUP_ID = "-1003548532520";
const CTO_ACCOUNT_ID = "cto";

const plugin = {
  id: "topic-engine",
  name: "Topic Engine",

  register(api: OpenClawPluginApi) {
    const send = (text: string) => {
      void api.runtime.channel.telegram
        .sendMessageTelegram(TG_GROUP_ID, text, { accountId: CTO_ACCOUNT_ID })
        .catch((err: unknown) => api.logger.error(`Topic engine send failed: ${err}`));
    };

    cron.schedule("30 9 * * 1-5", () => send(TOPIC_TEMPLATES.standup()));
    cron.schedule("0 14 * * 2,4", () => send(TOPIC_TEMPLATES.techReview()));
    cron.schedule("0 10 * * 1", () => send(TOPIC_TEMPLATES.sprintPlanning()));

    api.logger.info(
      "Topic engine: schedules registered (standup 9:30 weekdays, tech review Tue/Thu 14:00, sprint Mon 10:00)",
    );
  },
};

export default plugin;

function formatDate(): string {
  return new Date().toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" });
}

export const TOPIC_TEMPLATES = {
  standup(): string {
    return `各位早上好！今天是${formatDate()}，开始每日站会。请各位简要分享：
1. 昨天完成了什么
2. 今天计划做什么
3. 有没有遇到什么阻碍

@李锋 @王浩 @陈雪 @赵林 请依次发言。`;
  },

  techReview(): string {
    const topics = [
      "当前系统架构中最需要改进的地方是什么？",
      "最近引入的技术选型，使用效果如何？",
      "有没有发现新的技术债务需要记录？",
      "性能方面有没有需要关注的瓶颈？",
      "安全性方面有没有需要改进的地方？",
    ];
    const pick = topics[Math.floor(Math.random() * topics.length)];
    return `${formatDate()} 技术评审时间到。今天的讨论话题：

${pick}

@李锋 请先分享你的看法，其他同学也请积极参与讨论。`;
  },

  sprintPlanning(): string {
    return `${formatDate()} Sprint 规划会议开始。

@赵林 请分享本周的产品优先级和待办事项。
@李锋 请从技术角度评估可行性。
@王浩 请评估开发工作量。
@陈雪 请确认测试策略和资源需求。

我会在讨论后做最终决策和资源分配。`;
  },
};

import type { DialogueHook } from "./contracts";
import { CAST } from "../game/group";
import type { DialogueContext, DialogueLine, SettlementReport } from "../game/types";
import { px, signedExact } from "../ui/format";

const NAMES = Object.fromEntries(CAST.map((member) => [member.id, member.name]));

function line(speakerId: string, text: string, tags: string[] = []): DialogueLine {
  return {
    speakerId,
    speakerName: speakerId === "player" ? "你" : (NAMES[speakerId] ?? speakerId),
    text,
    tags,
  };
}

/**
 * Named-cast fallback used only when dialogue/ is not on this branch yet.
 * The real bank lives with the dialogue workstream; this hook does not replace it.
 */
export function createPlaceholderDialogue(): DialogueHook {
  return {
    playerOrder(side, price, shares = 10) {
      return line(
        "player",
        side === "buy"
          ? `買進 ${shares} 股，成交 ${px(price)}。`
          : `賣出 ${shares} 股，成交 ${px(price)}。`,
      );
    },
    memberOrder(memberId, side, price, shares = 10) {
      return line(
        memberId,
        side === "buy"
          ? `我買進 ${shares} 股，成交 ${px(price)}。`
          : `我賣出 ${shares} 股，成交 ${px(price)}。`,
      );
    },
    settlementScript(args: {
      groupName: string;
      reports: SettlementReport[];
      rng: () => number;
    }) {
      return [
        line("guan", `${args.groupName} 收盤了。先把結果報完，再互相吐槽。`),
        ...args.reports.map((report) =>
          line(report.id, `我今天 ${signedExact(report.pnl)}。`),
        ),
        line("kai", "老周你今天又在等，等到收盤才肯講話。"),
        line("lin", "阿凱，賺賠先放下。明天還是先講停損。"),
        line("guan", `吐槽可以，催單不行。${args.groupName} 明天照樣先看再決定。`),
      ];
    },
    innerThought(pnl: number) {
      if (pnl > 0) return "今天有守住。明天還是先看完，再動手。";
      if (pnl < 0) return "今天虧了。明天先把停損講清楚。";
      return "今天幾乎沒動。先把流程走完，也算數。";
    },
    linesFor(context: DialogueContext): DialogueLine[] {
      switch (context.event) {
        case "name_group":
          return [line("guan", "先幫 {groupName} 把名字定下來。")];
        case "join":
          return [line("guan", "加入 {groupName} 之後才能開盤。")];
        case "day_start":
          return [
            line("guan", "今天在 {groupName} 練流程。先看完這一段，再決定要不要動手。"),
            line("kai", "開了！我眼睛已經熱好了。", ["eager"]),
          ];
        case "segment_play":
          return [
            line(
              "zhou",
              context.segmentIndex === 0
                ? "第一段先看，急什麼。"
                : "下一段來了，先看量再講話。",
            ),
          ];
        case "key_candle":
          return [
            line(
              context.changePct >= 0 ? "kai" : "zhe",
              context.changePct >= 0
                ? "這根衝出去了，先看是不是真的。"
                : "殺成這樣，先別急著當英雄。",
              ["eager"],
            ),
            line("nana", "我心跳有點快，這根好兇。", ["nervous"]),
          ];
        case "breakout":
          return [
            line(
              "kai",
              context.changePct >= 0
                ? "{groupName}看這根，前高被掀開了！"
                : "{groupName}看這根，前低被砸穿了！",
              ["eager"],
            ),
            line("lin", "先確認是不是真的離開區間，別只看熱鬧。", ["risk"]),
          ];
        case "fakeout":
          return [
            line("zhe", "{groupName}先看清楚，這根又收回去了。", ["skeptic"]),
            line("lin", "假突破先當沒發生，部位不要跟著衝。", ["risk"]),
          ];
        case "reversal":
          return [
            line("zhe", "方向翻了。剛才追的人，現在要不要先停？", ["skeptic"]),
            line("yu", "{groupName}裡誰還敢說這段會一直走？", ["nervous"]),
          ];
        case "stall":
          return [
            line("zhou", "停住了。{groupName}先別搶著下結論。", ["patient"]),
            line("mei", "振幅收窄，這段先當整理看。", ["data"]),
          ];
        case "reveal":
          return [
            line("mei", `本段收在 ${context.lastPrice.toFixed(2)}。條件先講清楚。`),
            line("lin", "數字看完再決定部位，不要先興奮。"),
          ];
        case "player_wait":
        case "hesitation":
          return [
            line("zhou", "等待也是操作。看過太多人等不及。"),
            line("yu", "這樣算猶豫嗎？我是不是也該再看一眼？"),
          ];
        case "player_buy":
          return [
            line("kai", "你買了！下一段會立刻給答案。"),
            line("zhe", "又有人追了？先看這是不是繳學費的節奏。"),
          ];
        case "player_sell":
          return [
            line("lin", "賣出可以，先講你是平倉還是反手。"),
            line("nana", "哇，真的按下去了。"),
          ];
        case "player_profit":
          return [line("nana", "有賺到！我先幫你開心一下。")];
        case "player_loss":
          return [line("lin", "這筆先認。停損比面子重要。")];
        case "npc_trade":
          return [line("guan", "群裡只是喊單，單子還是你自己下。")];
        case "day_end":
        case "result":
          return [
            line("guan", "收盤了。這是練習，先把理由講清楚。"),
            line("yu", "我今天學到一件事：沒看完就不要猜。"),
          ];
        default:
          return [];
      }
    },
  };
}

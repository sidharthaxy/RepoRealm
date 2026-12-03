import type { JoinCard as Card } from "@reporealm/shared";
import { lookFor } from "../forge/characters.ts";
import { game } from "../game/Game.ts";
import { useUi } from "../store/ui.ts";
import { portraitUrl } from "./art.ts";
import { cardWords, removeCard } from "./joinCards.ts";
import { Btn, Panel } from "./Pixel.tsx";
import { AllianceProposalPrompt } from "./Social.tsx";

/** Answer a Join_Card: it leaves the queue at once and the host decides what happens. */
export function answerCard(card: Card, accept: boolean): void {
  game.act({ type: "card:answer", cardId: card.id, accept });
  // Someone to walk to: the Will-o'-wisp shows the way (a knock or a join brings them here instead).
  if (accept && card.kind !== "knock" && card.kind !== "join") game.guideTo(card.fromId);
  const s = useUi.getState();
  s.set({ cards: removeCard(s.cards, card.id) });
}

/**
 * The one prompt for every request to be somewhere together (Requirement 42): who, where, and
 * Accept or Not now, one at a time. It sits above open panels, so Y and N never answer a card
 * that can't be seen.
 */
function JoinCard() {
  const queue = useUi((s) => s.cards);
  const permission = useUi((s) => !!s.permission);
  const card = queue[0];
  if (!card) return null;
  const w = cardWords(card);
  return (
    <div className="pointer-events-auto w-[min(440px,92vw)]" role="alertdialog" aria-label={`${w.title}: ${w.text}`} key={card.id}>
      <Panel style="parchment">
        <div className="flex items-center gap-3">
          <img src={portraitUrl(card.fromId, lookFor(card.appearance))} alt="" className="pixel h-12 w-12 shrink-0 border-[3px] border-ink" />
          <div className="min-w-0 flex-1">
            <div className="flex font-pixel text-[10px] uppercase text-parch-700">
              <span className="flex-1">{w.title}</span>
              {queue.length > 1 && <span>{queue.length - 1} more waiting</span>}
            </div>
            <div className="text-[16px] font-semibold leading-snug">{w.text}</div>
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          <Btn tone="moss" className="flex-1" onClick={() => answerCard(card, true)} hint={permission ? undefined : "Y"}>
            {w.yes}
          </Btn>
          <Btn className="flex-1" onClick={() => answerCard(card, false)} hint={permission ? undefined : "N"}>
            {w.no}
          </Btn>
        </div>
      </Panel>
    </div>
  );
}

export function JoinCards() {
  return (
    <div className="pointer-events-none absolute left-1/2 top-[88px] z-30 flex -translate-x-1/2 flex-col gap-2">
      <JoinCard />
      <AllianceProposalPrompt />
    </div>
  );
}

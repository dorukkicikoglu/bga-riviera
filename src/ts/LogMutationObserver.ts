/**
 *------
 * BGA framework: Gregory Isabelli & Emmanuel Colin & BoardGameArena
 * Riviera implementation : © Doruk Kicikoglu <doruk.kicikoglu@gmail.com>
 *
 * This code has been produced on the BGA studio platform for use on http://boardgamearena.com.
 * See http://en.boardgamearena.com/#!doc/Studio for more information.
 * -----
 *
 * LogMutationObserver.ts
 */
import { Game } from "./Game";
import { StartTokenHandler } from "./StartTokenHandler";

interface LogRowData { //this is used to return strings containing log-class-tag divs
    log_html: string;
    log_class: string;
}

export class LogMutationObserver{
	private nextTimestampValue:string = '';

    constructor(private game: Game) {
		this.observeLogs();
    }

    private observeLogs(): void{
        let observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                if (mutation.type === 'childList') {
                    mutation.addedNodes.forEach((node: HTMLDivElement) => {
                        if (node.nodeType === 1 && node.tagName.toLowerCase() === 'div' && node.classList.contains('log')){
                            this.processLogDiv(node);
                        }
                    });
                }
            });
        });

        // Configure the MutationObserver to observe changes to the container's child nodes
        const config = {
            childList: true,
            subtree: true // Set to true if you want to observe all descendants of the container
        };

        // Start observing the container
        observer.observe($('logs'), config);
        observer.observe($('chatbar'), config); //mobile notifs

        if(this.game.isReplay()){ //to observe replayLogs that appears at the bottom of the page on replays
            let replayLogsObserverStarted = false;
            const replayLogsObserver = new MutationObserver((mutations, obs) => {
              for (const mutation of mutations) {
                if (mutation.addedNodes.length) {
                    mutation.addedNodes.forEach((node: HTMLDivElement) => {
                        if(!replayLogsObserverStarted && node instanceof HTMLElement && node.id.startsWith('replaylogs')) {
                            this.processLogDiv(node);
                        }
                    });
                }
              }
            });
            replayLogsObserver.observe(document.body, { childList: true, subtree: true });
        }
    }

    private processLogDiv(node: HTMLDivElement): void{
        const classTags: HTMLDivElement[] = Array.from(node.querySelectorAll('*[log-class-tag]'));

        for(const classTag of classTags){
            const logClassName: string = classTag.getAttribute('log-class-tag');

            let parentLog: HTMLDivElement = null;
            let current: HTMLDivElement = classTag;
            while (current) {
                if (current.classList.contains('gamelogreview') || current.classList.contains('log')) {
                    parentLog = current;
                    break;
                }
                current = current.parentElement as HTMLDivElement;
            }

            if(parentLog)
                parentLog.classList.add('a-game-log', logClassName);
        }

        classTags.forEach(classTag => classTag.remove());

        this.game.tooltipHandler?.addTooltipsToCardsIn(node); //power cards and Last Chance shown in this row
        
        node.querySelectorAll('.playername').forEach((playerName: HTMLElement) => {
            playerName.setAttribute('player-color', this.game.rgbToHex(window.getComputedStyle(playerName).color));
        });

        if(this.game.isDesktop() && node.classList.contains('a-game-log')){
            let timestamp: HTMLDivElement[] = Array.from(node.querySelectorAll('.timestamp'));
            if(timestamp.length > 0){
                this.nextTimestampValue = timestamp[0].innerText;
            } else if(this.observeLogs.hasOwnProperty('nextTimestampValue')){
                let newTimestamp: HTMLDivElement = document.createElement('div');
                newTimestamp.classList.add('timestamp');
                newTimestamp.innerHTML = this.nextTimestampValue;

                node.appendChild(newTimestamp);
            }
        }
    }

    //gapBefore: the row starts a new group in the log (log-gap-before, a gap on the side of the previous row). Decided from the
    //notification's args, never from the rows around it, so live rows, F5 and replays all get the same gaps
    private addLogClassTag(logHTML: string, logClass: string, gapBefore: boolean = false): LogRowData {
        const gapTagHTML = gapBefore ? '<div log-class-tag="log-gap-before"></div>' : '';
        return { log_html: logHTML + `<div log-class-tag="${logClass}"></div>` + gapTagHTML, log_class: logClass };
    }

    //create specific log types
    //styled like the spotlight banners: the text between two gold lines ending in diamonds
    public createLogNewRound(roundNumber: number): LogRowData {
        let logHTML = `
            <div class="new-round-row">
                <span class="new-round-ornament" aria-hidden="true"></span>
                <span class="new-round-text">${_('Round ${roundNumber}').replace('${roundNumber}', roundNumber.toString())}</span>
                <span class="new-round-ornament" aria-hidden="true"></span>
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'new-round-log', roundNumber > 1); //Round 1 is the game's first row
    }

    public createLogDiceRolled(dice: RivieraDie[], firstRollOfRound: boolean): LogRowData {
        const diceHTML = dice.filter(dieData => dieData.value !== null).map(dieData => this.game.diceHandler.createDieDiv(dieData).outerHTML).join('');

        let logHTML = `
            <div class="dice-rolled-row">
                ${diceHTML}
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'dice-rolled-log', !firstRollOfRound); //a round's first roll stays with its "Round N" row
    }

    public createLogCardsRevealed(reveals: CardReveal[]): LogRowData {
        const revealsHTML = reveals.map(reveal => {
            //a card as the status bar's circular card icon with its power icon, a card-1 chain's cards right after it in the same
            //icons container; Last Chance has no icon, so it stays a mini card
            const choiceHTML = (reveal.choice === 'card' && reveal.card) ? this.getCardIconsHTML([reveal.card, ...(reveal.extra_cards_POWER1 ?? [])], true) : `<div class="minimised-card-icon">${this.game.createLastChanceDiv().outerHTML}</div>`;
            //one table row: name, arrow, cards (the row's grid lays the entries out as columns)
            return `
                <div class="reveal-entry">
                    ${this.getCutPlayerNameHTML(reveal.player_id)}
                    <i class="log-arrow place-under-icon fa6 fa-share" aria-hidden="true"></i>
                    <span class="reveal-cards">${choiceHTML}</span>
                </div>`;
        }).join('');

        let logHTML = `
            <div class="cards-revealed-row">
                ${revealsHTML}
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'cards-revealed-log');
    }

    //icons only: "name → [Last Chance]", the reveal row's arrow and mini card (the server's LAST_CHANCE_LOG_STR is the
    //plain-text fallback)
    public createLogLastChanceUsed(player_id: number): LogRowData {
        let logHTML = `
            <div class="last-chance-row">
                ${this.getCutPlayerNameHTML(player_id)}
                <i class="fa6 fa-arrow-right last-chance-arrow" aria-hidden="true"></i>
                <div class="minimised-card-icon">${this.game.createLastChanceDiv().outerHTML}</div>
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'last-chance-log');
    }

    public createLogPlayerCrashed(player_id: number): LogRowData {
        //icons only: "[bomb] name [bomb]" (the server's CRASH_LOG_STR is the plain-text fallback)
        let logHTML = `
            <div class="player-crashed-row">
                <i class="fa6 fa-bomb" aria-hidden="true"></i>
                ${this.getCutPlayerNameHTML(player_id)}
                <i class="fa6 fa-bomb" aria-hidden="true"></i>
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'crash-log');
    }

    //"★ name / GRAND SLAM! ★": the name on the first line (cut like the reveal rows', full name in its title), "Grand Slam!" (the
    //spotlight banner's string) on the second, a star on each side, out of the translated strings
    public createLogGrandSlam(player_id: number): LogRowData {
        let logHTML = `
            <div class="grand-slam-row">
                <span class="grand-slam-star" aria-hidden="true">★</span>
                <span class="grand-slam-lines">
                    ${this.getCutPlayerNameHTML(player_id)}
                    <span class="grand-slam-title">${_('Grand Slam!')}</span>
                </span>
                <span class="grand-slam-star" aria-hidden="true">★</span>
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'grand-slam-log');
    }

    public createLogStartTokenPassed(player_id: number): LogRowData {
        //icons only: "name ⇐ [Start token]" (the server's START_TOKEN_LOG_STR is the plain-text fallback)
        let logHTML = `
            <div class="start-token-row">
                ${this.getCutPlayerNameHTML(player_id)}
                ${LogMutationObserver.getDoubleArrowLeftHTML('start-token-arrow')}
                <div class="start-token mini-start-token" style="--start-token-color: #${this.game.getPlayerColor(player_id) ?? '000000'}">${StartTokenHandler.LAYERS_HTML}</div>
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'start-token-log');
    }

    //one line per player, stoppers, then More, then players who crashed this round, each group clockwise from the Start token
    //holder (the rows' order): "name [bank icon] N ★" with the stars banked, "name [forward]", "name [bomb]" (the crash row's
    //icon). Each icon sits in a fixed-width slot, so they all share one vertical axis; the play and bomb icons' titles name them
    public createLogStopOrMoreRevealed(rows: StopOrMoreRow[]): LogRowData {
        const iconsHTML: Record<StopOrMoreRow['choice'], string> = {
            stop: this.game.getBankIconHtml('log-bank-icon'),
            more: `<i class="fa6 fa-forward stop-or-more-icon" title="${_('Continues').replace(/"/g, '&quot;')}"></i>`,
            crash: `<i class="fa6 fa-bomb stop-or-more-icon" title="${_('Crashed').replace(/"/g, '&quot;')}"></i>`,
        };
        const linesByChoice: Record<StopOrMoreRow['choice'], string[]> = { stop: [], more: [], crash: [] };
        for(const row of rows){
            //a stopper's stars (rows logged before they were sent have none)
            const starsHTML = (row.choice === 'stop' && row.stars !== undefined && row.stars !== null) ? `<span class="stop-or-more-stars"><b class="stop-or-more-amount">${row.stars}</b>&nbsp;<span class="stop-or-more-star">★</span></span>` : '';
            linesByChoice[row.choice].push(`
                <div class="stop-or-more-line">
                    ${this.game.divColoredPlayer(row.player_id, {class: 'playername'})}
                    <span class="stop-or-more-choice"><span class="stop-or-more-icon-slot">${iconsHTML[row.choice]}</span>${starsHTML}</span>
                </div>`);
        }

        const choiceLinesHTML = linesByChoice.stop.join('') + linesByChoice.more.join('') + linesByChoice.crash.join('');

        let logHTML = `
            <div class="stop-or-more-row">
                ${choiceLinesHTML}
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'stop-or-more-log');
    }

    //icons only: "name [die]", the reserved die blank (it is rolled again, so no value) with a lock on it, in its color with the
    //solid card 2 ring in the owner's color, as in the dice area (the server's DIE_RESERVED_POWER2_LOG_STR is the plain-text
    //fallback)
    public createLogDieReservedPOWER2(player_id: number, die: RivieraDie): LogRowData {
        let logHTML = `
            <div class="die-reserved-row">
                ${this.game.divColoredPlayer(player_id, {class: 'playername'})}
                ${this.getBlankMiniDieHTML({ ...die, pending_reserved_by_POWER2: null }, 'fa-lock')}
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'die-reserved-power2-log');
    }

    //icons only: "name [plus] [die]", the golden die blank (it has no value until the next roll), as big as the card 2 row's
    //die but with no ring and a flat gold face (the server's GOLDEN_DIE_POWER11_LOG_STR is the plain-text fallback)
    public createLogGoldenDiePOWER11(player_id: number): LogRowData {
        const goldenDie: RivieraDie = { color: 'gold', value: null, reserved_by_POWER2: null, pending_reserved_by_POWER2: null, modified_by_POWER9: false, in_use_by_POWER11: true, pending_in_use_by_POWER11: [] };
        let logHTML = `
            <div class="golden-die-row">
                ${this.game.divColoredPlayer(player_id, {class: 'playername'})}
                <i class="fa6 fa-solid fa-plus golden-die-plus" aria-hidden="true"></i>
                ${this.getBlankMiniDieHTML(goldenDie)}
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'golden-die-power11-log');
    }

    //icons only: "name [9]: [old die] → [new die]", the 9 that gave the power as the circular card icon (the server's
    //DIE_MODIFIED_POWER9_LOG_STR is the plain-text fallback). moveID tags the row, so a card 9 undo can remove it
    //(removeDieModifiedLogPOWER9)
    public createLogDieModifiedPOWER9(player_id: number, card: RivieraCard | null, dieColor: DieColor, oldValue: number, newValue: number, moveID: number): LogRowData {
        const oldDie: RivieraDie = { color: dieColor, value: oldValue, reserved_by_POWER2: null, pending_reserved_by_POWER2: null, modified_by_POWER9: false, in_use_by_POWER11: true, pending_in_use_by_POWER11: [] };
        const newDie: RivieraDie = { ...oldDie, value: newValue };
        //rows logged before the card was sent have no card: the colon goes with it
        const cardHTML = card ? `<span class="die-modified-card">${this.getCardIconsHTML([card])}<span class="die-modified-colon">:</span></span>` : '';
        let logHTML = `
            <div class="die-modified-row" data-move-id="${moveID}">
                ${this.game.divColoredPlayer(player_id, {class: 'playername'})}
                ${cardHTML}
                ${this.getMiniDieHTML(oldDie)}
                <i class="fa6 fa-arrow-right die-modified-arrow" aria-hidden="true"></i>
                ${this.getMiniDieHTML(newDie)}
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'die-modified-power9-log');
    }

    //the server removes the row from the stored logs (F5, replay); this removes it from the logs already on the page (desktop and mobile)
    public removeDieModifiedLogPOWER9(moveID: number): void {
        document.querySelectorAll(`.die-modified-row[data-move-id="${moveID}"]`).forEach(row => {
            (row.closest('.log, .gamelogreview') ?? row).remove();
        });
    }

    //card 10: one row for everyone. The owner and the victim got the cards (ownerGives / targetGives set, from the
    //notification's _private); everyone else sees card backs
    public createLogCardsSwappedPOWER10(owner_id: number, target_id: number, ownerGives: RivieraCard[] | null, targetGives: RivieraCard[] | null, count: number): LogRowData {
        //the backs go in the icons' container too, so both views space their cards the same way
        const ownerCardsHTML = ownerGives ? this.getCardIconsHTML(ownerGives) : `<span class="log-card-icons">${this.getMiniCardBacksHTML(count)}</span>`;
        const targetCardsHTML = targetGives ? this.getCardIconsHTML(targetGives) : `<span class="log-card-icons">${this.getMiniCardBacksHTML(count)}</span>`;

        //"owner [cards] ⇄ [cards] target", on one line: each side's cards next to its player
        let logHTML = `
            <div class="cards-swapped-row">
                ${this.getCutPlayerNameHTML(owner_id)}${ownerCardsHTML}
                <span class="log-arrow">⇄</span>
                ${targetCardsHTML}${this.getCutPlayerNameHTML(target_id)}
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'cards-swapped-power10-log');
    }

    //card 10 with no opponent left: one row for everyone, icons only like the swap row's: "name [discarded] ⇄ [drawn]" (the
    //server's CARDS_REDRAWN_POWER10_LOG_STR is the plain-text fallback). The owner sees the cards (from _private), everyone
    //else card backs, in the icons' container like the swap row's
    public createLogCardsRedrawnPOWER10(player_id: number, discarded: RivieraCard[] | null, drawn: RivieraCard[] | null, count: number): LogRowData {
        const discardedHTML = discarded ? this.getCardIconsHTML(discarded) : `<span class="log-card-icons">${this.getMiniCardBacksHTML(count)}</span>`;
        const drawnHTML = drawn ? this.getCardIconsHTML(drawn) : `<span class="log-card-icons">${this.getMiniCardBacksHTML(count)}</span>`;

        let logHTML = `
            <div class="cards-redrawn-row">
                ${this.getCutPlayerNameHTML(player_id)}${discardedHTML}
                <span class="log-arrow">⇄</span>
                ${drawnHTML}
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'cards-redrawn-power10-log');
    }

    //icons only: "name [ban] [card]", the card as the circular card icon (the server's POWER_SKIPPED_LOG_STR is the plain-text
    //fallback). Only a card 10 skipped with no target and nothing to draw (reason 'emptyDiscard') ends with a short reason, so
    //it doesn't read as a choice; any other reason (old rows' 'nothing_to_draw' / 'not_enough_cards') is ignored
    public createLogPowerSkipped(player_id: number, value: number, card: RivieraCard | null, reason?: string): LogRowData {
        const cardHTML = card ? this.getCardIconsHTML([card]) : `<b>${value}</b>`;
        const reasonHTML = reason === 'emptyDiscard' ? `<span class="power-skipped-reason">${_('discard pile empty')}</span>` : '';

        let logHTML = `
            <div class="power-skipped-row">
                ${this.game.divColoredPlayer(player_id, {class: 'playername'})}
                <i class="fa6 fa-ban power-skipped-ban" aria-hidden="true"></i>
                ${cardHTML}${reasonHTML}
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'power-skipped-log');
    }

    //the game ends: everyone at the top score wins (equal scores share the win). grandSlamStars (not null after a simultaneous
    //Grand Slam): the winners' stars, which decided it (one winner) or which they share the win on (several)
    public createLogGameEnd(winner_ids: number[], winningScore: number, grandSlamStars: number | null = null): LogRowData {
        const iWin = winner_ids.includes(this.game.getMyPlayerID());
        const otherWinnersHTML = winner_ids.filter(player_id => player_id !== this.game.getMyPlayerID()).map(player_id => this.game.divColoredPlayer(player_id, {class: 'playername'}));
        const isGrandSlamTie = grandSlamStars !== null && grandSlamStars !== undefined;

        //one string per case, since other languages conjugate "you", one other player and several players differently
        let gameEndText: string;
        if(isGrandSlamTie){
            if(iWin)
                gameEndText = (otherWinnersHTML.length === 0) ? _('Simultaneous Grand Slam: ${you} win with more stars (${stars} ★)') : _('Simultaneous Grand Slam: ${you} and ${players} share the win with ${stars} ★ each');
            else gameEndText = (otherWinnersHTML.length === 1) ? _('Simultaneous Grand Slam: ${player_name} wins with more stars (${stars} ★)') : _('Simultaneous Grand Slam: ${players} share the win with ${stars} ★ each');
        }
        else if(iWin)
            gameEndText = (otherWinnersHTML.length === 0) ? _('${you} win with ${stars} ★') : _('${you} and ${players} win with ${stars} ★');
        else gameEndText = (otherWinnersHTML.length === 1) ? _('${player_name} wins with ${stars} ★') : _('${players} win with ${stars} ★');

        const gameEndHTML = gameEndText
            .replace('${you}', this.game.divYou({class: 'playername'}))
            .replace('${player_name}', otherWinnersHTML[0] ?? '')
            .replace('${players}', otherWinnersHTML.join(', '))
            .replace('${stars}', `<b>${isGrandSlamTie ? grandSlamStars : winningScore}</b>`);

        let logHTML = `
            <div class="game-end-row">
                <i class="fa6 fa-trophy"></i>&nbsp;${gameEndHTML}
            </div>` + ' &nbsp;';

        return this.addLogClassTag(logHTML, 'game-end-log');
    }

    //the status bar's circular card icons (Game.getStatusCardIconHTML), sized for the log by .log-card-icons. withPowerIcons:
    //each power card with its power badge, as in the status bar (Game.getStatusCardWithPowerHTML)
    private getCardIconsHTML(cards: RivieraCard[], withPowerIcons: boolean = false): string {
        const iconsHTML = cards.map(card => withPowerIcons ? this.game.getStatusCardWithPowerHTML(card) : this.game.getStatusCardIconHTML(card)).join('');
        return `<span class="log-card-icons">${iconsHTML}</span>`;
    }

    private getMiniCardBacksHTML(count: number): string {
        let backsHTML = '';
        for(let i = 0; i < count; i++)
            backsHTML += `<div class="minimised-card-icon">${this.game.createCardBackDiv().outerHTML}</div>`;
        return backsHTML;
    }

    //a player name the row's CSS cuts with an ellipsis (max-width), so its title shows it whole
    private getCutPlayerNameHTML(player_id: number): string {
        const nameText = (player_id === this.game.getMyPlayerID()) ? _('You') : this.game.getPlayerName(player_id);
        return this.game.divColoredPlayer(player_id, {class: 'playername', title: nameText.replace(/"/g, '&quot;')});
    }

    //"⇐" in the fa6 arrows' style: Font Awesome 6 Free's solid arrow-left (same viewBox, same arrowhead, same length), its
    //single 64-unit shaft replaced by two bars, centered on the arrow's middle line. Each bar's outer edge meets the inside of
    //an arm and the gap ends in the head's inner corner, so the bars join the head at any gap. Filled in the text color, 1em
    //tall like the fa6 glyphs
    public static getDoubleArrowLeftHTML(className: string): string {
        const barThickness = 40; //viewBox units (the fa6 shaft is 64). Thinner bars blur into one shaft at the logs' 15px
        const gap = 64; //viewBox units between the two bars; at most 194, where the bars reach the ends of the arms
        //the head's inner edges: the upper arm runs along x = 333.3 - y, the lower one along x = y - 178.8, meeting at (77.3, 256)
        const gapTop = 256 - gap / 2, gapBottom = 256 + gap / 2;
        const barsTop = gapTop - barThickness, barsBottom = gapBottom + barThickness;
        const barEndX = 448 - barThickness / 2; //where each bar's rounded end starts, so it ends at the shaft's x = 448
        const roundEnd = `a${barThickness / 2} ${barThickness / 2} 0 0 0 0-${barThickness}`;
        const path = 'M9.4 233.4c-12.5 12.5-12.5 32.8 0 45.3l160 160c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3'
            + `L${barsBottom - 178.8} ${barsBottom}H${barEndX}${roundEnd}H${gapBottom - 178.8}L77.3 256L${333.3 - gapTop} ${gapTop}H${barEndX}${roundEnd}H${333.3 - barsTop}`
            + 'L214.6 118.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0l-160 160z';

        return `<svg class="${className}" width="0.875em" height="1em" viewBox="0 0 448 512" fill="currentColor" aria-hidden="true">
                    <path d="${path}"/>
                </svg>`;
    }

    private getMiniDieHTML(die: RivieraDie): string {
        return this.game.diceHandler.createDieDiv(die).outerHTML;
    }

    //a die with no face, with a Font Awesome icon centred on it when iconClass is given (fa-lock for card 2): data-value
    //"blank" matches no pip rule, so no pips show, and unlike "" (no value) it is not hidden
    private getBlankMiniDieHTML(die: RivieraDie, iconClass: string | null = null): string {
        const aDie = this.game.diceHandler.createDieDiv(die);
        aDie.setAttribute('data-value', 'blank');
        if(iconClass)
            aDie.insertAdjacentHTML('beforeend', `<i class="fa6 ${iconClass} log-die-icon" aria-hidden="true"></i>`);
        return aDie.outerHTML;
    }
}

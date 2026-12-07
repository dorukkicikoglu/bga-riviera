/**
 *------
 * BGA framework: Gregory Isabelli & Emmanuel Colin & BoardGameArena
 * Riviera implementation : © Doruk Kicikoglu <doruk.kicikoglu@gmail.com>
 *
 * This code has been produced on the BGA studio platform for use on http://boardgamearena.com.
 * See http://en.boardgamearena.com/#!doc/Studio for more information.
 * -----
 *
 * HandHandler.ts
 */
import { Game, PreparedSlide } from "./Game";
import { PlayedColumnHandler } from "./PlayedColumnHandler";
import { POWER_CARD_VALUES } from "./TooltipHandler";

export class HandHandler{
    private static readonly SELECTED_CARD_CLASS = 'selected-hand-card';
    private static readonly CHOSEN_CARD_CLASS = 'chosen-card';
    private static readonly UNDOABLE_CHOSEN_CARD_CLASS = 'undoable-chosen-card'; //a set-aside card whose choice Undo can still take back: clicking it is the Undo button
    private static readonly SELECTABLE_CARD_CLASS = 'selectable-card';
    private static readonly PLAYABLE_POWER_CARD_CLASS = 'playable-power-card'; //a playable power card glows cream instead of gold
    private static readonly CARD_GLOW_ANIMATIONS = ['selectable-card-glow-pulse', 'mobile-selectable-card-glow-pulse']; //Game.scss keyframes
    private static readonly SELECTABLE_WITHOUT_GLOW_CLASS = 'selectable-without-glow'; //on the cards container: Expert mode's PlayCard, every card selectable and none glowing
    private static readonly REJECTED_CARD_CLASS = 'rejected-hand-card'; //Expert mode: the one-shot shake of an unplayable card that was clicked
    private static readonly REJECTED_CARD_POPUP_ID = 'rejected-card-popup';
    private static readonly REJECTED_CARD_POPUP_GAP = 8; //px between the popup and the card, and the least between the popup and the window's edges
    //new hand (setHand): the previous round's leftover cards sweep out up-left (Game.sweepCardsOffScreen) while the new hand
    //is dealt right to left, every new card travelling the same path, shifted to its own slot, in from the top-left along
    //Game.CARD_SWEEP_ANGLE. A card 10 redraw deals its drawn cards the same way. Durations, staggers, easings and the
    //angle: Game.CARD_DEAL_* / CARD_SWEEP_* (the redraw's own durations and staggers: Game.REDRAW_*)
    private static readonly DEAL_X_OFFSET = 1.2; //a card starts at least this share of the window width to the left of its slot (and up along the angle)
    private static readonly GAME_OVER_EMPTY_HAND_CLASS = 'game-over-empty-hand'; //hides the hand once the game is over with no card left
    private static readonly SELECTION_STATES = ['PlayCard', 'SwapCards'];
    private static readonly DEFAULT_CARD_OVERLAP = 0.1; //share of a card width each card covers of the one before
    private static readonly MAX_CARD_OVERLAP = 0.7;
    private static readonly MOBILE_HAND_SPAN_PERCENT = 99; //like Fugu: on mobile the hand spans 99% of its container's width
    private static readonly MOBILE_MAX_CARD_OVERLAP = 0.85; //on mobile a card may cover this share of the one before
    private static readonly RESIZE_DEBOUNCE_TIME = 100;

    private handContainer: HTMLDivElement;
    private cardsContainer: HTMLDivElement;
    private maxSelectedCards: number = 1;
    private selectionCounter: number = 0; //stamps data-selection-order on each selected card, so selections read back in the order they were made
    private resizeDebounceTimeout: ReturnType<typeof setTimeout> | null = null;
    private rejectedCardPopupTimeout: ReturnType<typeof setTimeout> | null = null;

    constructor(private game: Game, private handData: RivieraCard[]) {
        // my hand only: spectators never get one, other players' hands are only counts on their player boards
        this.handContainer = document.querySelector('#my-hand-container');
        this.handContainer.classList.add('a-hand-container');
        this.handContainer.setAttribute('data-owner-id', `${this.game.getMyPlayerID()}`);
        this.handContainer.style.setProperty('--hand-owner-color', '#' + this.game.getPlayerColor(this.game.getMyPlayerID()));

        this.handContainer.innerHTML = `
            <div class="my-hand-title">
                <div class="my-hand-title-text">${_('Your hand')}</div>
            </div>
            <div class="cards-container"></div>
        `;

        this.cardsContainer = this.handContainer.querySelector('.cards-container') as HTMLDivElement;
        this.cardsContainer.addEventListener('click', (event: Event) => { this.cardsContainerClicked(event); });
        this.cardsContainer.addEventListener('animationstart', (event: AnimationEvent) => { this.syncCardGlow(event); });

        this.displayHand();
    }

    private displayHand(): void{
        this.cardsContainer.innerHTML = ''; // Clear existing cards

        for(let cardData of this.getSortedHandData())
            this.insertCardToHand(cardData);

        this.recomputeCardSpacing();
    }

    //called by Game.onScreenWidthChange (BGA's resize hook, covers orientation changes too): the screen can change without
    //the hand changing, so the spacing is recomputed on its own trigger too, debounced like Fugu's recomputeMobileCardSpacing
    public recomputeCardSpacingAfterResize(): void{
        if(this.resizeDebounceTimeout)
            clearTimeout(this.resizeDebounceTimeout);

        this.resizeDebounceTimeout = setTimeout(() => this.recomputeCardSpacing(), HandHandler.RESIZE_DEBOUNCE_TIME);
    }

    //the hand always fits on one row. Desktop: cards overlap more only when they wouldn't fit. Mobile: Fugu's spacing
    public recomputeCardSpacing(): void{
        if(this.game.isMobile())
            this.applyMobileCardSpacing();
        else this.applyDesktopCardSpacing();
    }

    private applyDesktopCardSpacing(): void{
        const cards = this.getCardDivs();
        cards.forEach(card => { card.style.marginLeft = null; card.style.marginRight = null; }); //left over from the mobile layout

        if(cards.length < 2 || this.cardsContainer.clientWidth === 0){
            this.cardsContainer.style.removeProperty('--hand-card-overlap');
            return;
        }

        const cardWidth = cards[0].offsetWidth;
        const neededOverlap = (cardWidth * cards.length - this.cardsContainer.clientWidth) / (cards.length - 1);
        const overlap = Math.min(cardWidth * HandHandler.MAX_CARD_OVERLAP, Math.max(cardWidth * HandHandler.DEFAULT_CARD_OVERLAP, neededOverlap));
        this.cardsContainer.style.setProperty('--hand-card-overlap', `${-overlap}px`);
    }

    //Fugu's applyMobileCardSpacing: every card but the last gets the same negative margin-right, in % of the container,
    //so the row (one line, every card at the same height) spans MOBILE_HAND_SPAN_PERCENT of it and stays centered. A short hand keeps the default overlap instead of
    //spreading out. Widths come from offsetWidth / clientWidth, so transforms and BGA's mobile scaling don't affect them
    private applyMobileCardSpacing(): void{
        this.cardsContainer.style.removeProperty('--hand-card-overlap');

        const cards = this.getCardDivs();
        if(cards.length === 0 || this.cardsContainer.clientWidth === 0)
            return;

        const cardWidthPercent = cards[0].offsetWidth / this.cardsContainer.clientWidth * 100;
        let marginPercent = (cards.length > 1) ? (HandHandler.MOBILE_HAND_SPAN_PERCENT - cards.length * cardWidthPercent) / (cards.length - 1) : 0;
        marginPercent = Math.min(marginPercent, -cardWidthPercent * HandHandler.DEFAULT_CARD_OVERLAP);
        marginPercent = Math.max(marginPercent, -cardWidthPercent * HandHandler.MOBILE_MAX_CARD_OVERLAP);

        cards.forEach((card, i) => {
            card.style.marginLeft = '0%';
            card.style.marginRight = (i === cards.length - 1) ? '0%' : `${marginPercent.toFixed(3)}%`;
        });
    }

    //sorted like the sprite: by color index, then value
    private getSortedHandData(): RivieraCard[]{
        return [...this.handData].sort((a, b) => (this.game.getColorIndex(a.color) - this.game.getColorIndex(b.color)) || (a.value - b.value));
    }

    private insertCardToHand(cardData: RivieraCard){
        let aCard = this.game.createCardDiv(cardData);
        this.cardsContainer.appendChild(aCard);
    }

    private cardsContainerClicked(event: Event){
        if(this.game.isInterfaceLocked())
            return;

        //a set-aside card while its choice can still be undone (the player is inactive by then): the same as the Undo button
        const clickedCard = (event.target as HTMLElement).closest('.a-card');
        if(clickedCard?.classList.contains(HandHandler.UNDOABLE_CHOSEN_CARD_CLASS)){
            this.game.undoableChosenCardClicked();
            return;
        }

        //another card while a choice can still be undone: PlayCard may take the choice back and select this card instead
        if(clickedCard && this.cardsContainer.querySelector('.a-card.' + HandHandler.UNDOABLE_CHOSEN_CARD_CLASS)){
            this.game.otherCardClickedWhileUndoable(parseInt(clickedCard.getAttribute('data-card-id')));
            return;
        }

        if(!this.game.bga.players.isCurrentPlayerActive())
            return;

        if(!HandHandler.SELECTION_STATES.includes(this.game.getGameStateName()))
            return;

        if(!(event.target as HTMLElement).classList.contains(HandHandler.SELECTABLE_CARD_CLASS))
            return;

        this.handCardClicked(event.target as HTMLDivElement);
    }

    //selecting a card only raises it; the status-bar confirmation sends it. With one card at most (card play),
    //a click moves the selection; with more (card 10), clicks add cards, and once the limit is reached a new card
    //replaces the oldest selected one (first in, first out). Clicking a selected card unselects it
    private handCardClicked(cardDiv: HTMLDivElement){
        const cardWasAlreadySelected: boolean = cardDiv.classList.contains(HandHandler.SELECTED_CARD_CLASS);

        //Expert mode: an unplayable card is rejected before anything is selected (or played, with "One-click card play")
        if(!cardWasAlreadySelected && !this.game.canSelectHandCard(parseInt(cardDiv.getAttribute('data-card-id')))){
            this.rejectCard(cardDiv);
            return;
        }

        if(cardWasAlreadySelected){
            cardDiv.classList.remove(HandHandler.SELECTED_CARD_CLASS);
        } else if(this.maxSelectedCards === 1){
            this.clearSelection();
            this.selectCard(cardDiv);
        } else {
            const selectedCards = this.getSelectedCardDivs();
            if(selectedCards.length >= this.maxSelectedCards)
                selectedCards[0].classList.remove(HandHandler.SELECTED_CARD_CLASS);
            this.selectCard(cardDiv);
        }

        this.game.handSelectionChanged();
    }

    //selects a selectable card without a click (PlayCard: the card clicked before an Undo went through), replacing any
    //selection. Doesn't call Game.handSelectionChanged: the caller updates the status bar. False if the card isn't selectable
    public selectCardByID(cardID: number): boolean{
        const cardDiv = this.cardsContainer.querySelector<HTMLDivElement>('.a-card.' + HandHandler.SELECTABLE_CARD_CLASS + '[data-card-id="' + cardID + '"]');
        if(!cardDiv)
            return false;

        this.clearSelection();
        this.selectCard(cardDiv);
        return true;
    }

    private selectCard(cardDiv: HTMLDivElement): void{
        this.selectionCounter++;
        cardDiv.setAttribute('data-selection-order', this.selectionCounter.toString());
        cardDiv.classList.add(HandHandler.SELECTED_CARD_CLASS);
    }

    //selected cards, oldest selection first
    private getSelectedCardDivs(): HTMLDivElement[]{
        const selectedCards = Array.from(this.cardsContainer.querySelectorAll<HTMLDivElement>('.a-card.' + HandHandler.SELECTED_CARD_CLASS));
        return selectedCards.sort((a, b) => parseInt(a.getAttribute('data-selection-order') ?? '0') - parseInt(b.getAttribute('data-selection-order') ?? '0'));
    }

    private clearSelection(): void{
        this.cardsContainer.querySelectorAll('.a-card.' + HandHandler.SELECTED_CARD_CLASS).forEach(card => card.classList.remove(HandHandler.SELECTED_CARD_CLASS));
    }

    public getSelectedCardID(): number | null{
        const selectedCard = this.cardsContainer.querySelector('.a-card.' + HandHandler.SELECTED_CARD_CLASS);
        return selectedCard ? parseInt(selectedCard.getAttribute('data-card-id')) : null;
    }

    //in selection order, oldest first
    public getSelectedCardIDs(): number[]{
        return this.getSelectedCardDivs().map(card => parseInt(card.getAttribute('data-card-id')));
    }

    public getSelectedCardData(): RivieraCard | null{
        const selectedCardID = this.getSelectedCardID();
        return selectedCardID === null ? null : this.getCardData(selectedCardID);
    }

    public getCardData(cardID: number): RivieraCard | null{
        return this.handData.find(card => card.card_id === cardID) ?? null;
    }

    //selectable cards glow, the others keep their normal look. isPlay: the cards are playable cards, so power cards get their own glow.
    //withGlow false (Expert mode's PlayCard): the cards get the selectable cursor but no glow, so every card looks the same
    public setSelectableCards(selectableCardIDs: number[], maxSelectedCards: number = 1, isPlay: boolean = false, withGlow: boolean = true): void{
        this.clearSelection();
        this.maxSelectedCards = maxSelectedCards;
        this.cardsContainer.classList.toggle(HandHandler.SELECTABLE_WITHOUT_GLOW_CLASS, !withGlow);

        for(let card of this.getCardDivs()){
            const isSelectable = selectableCardIDs.includes(parseInt(card.getAttribute('data-card-id')));
            card.classList.toggle(HandHandler.SELECTABLE_CARD_CLASS, isSelectable);
            card.classList.toggle(HandHandler.PLAYABLE_POWER_CARD_CLASS, isSelectable && isPlay && POWER_CARD_VALUES.includes(parseInt(card.getAttribute('data-value'))));
        }
    }

    //cards that start glowing together are already in phase; a card that starts while others already pulse (a later
    //setSelectableCards that keeps some cards playable) joins their phase, so gold and power cards always peak together
    private syncCardGlow(event: AnimationEvent): void{
        if(!HandHandler.CARD_GLOW_ANIMATIONS.includes(event.animationName))
            return;

        const isCardGlow = (animation: Animation) => animation instanceof CSSAnimation && HandHandler.CARD_GLOW_ANIMATIONS.includes(animation.animationName);
        const runningGlow = this.cardsContainer.getAnimations({ subtree: true })
            .find(animation => isCardGlow(animation) && (animation.effect as KeyframeEffect)?.target !== event.target && animation.startTime !== null);
        if(!runningGlow)
            return;

        for(let animation of (event.target as HTMLElement).getAnimations())
            if(isCardGlow(animation))
                animation.startTime = runningGlow.startTime;
    }

    public clearSelectableCards(): void{
        this.clearSelection();
        this.cardsContainer.classList.remove(HandHandler.SELECTABLE_WITHOUT_GLOW_CLASS);
        for(let card of this.getCardDivs())
            card.classList.remove(HandHandler.SELECTABLE_CARD_CLASS, HandHandler.PLAYABLE_POWER_CARD_CLASS);
    }

    //the cards chosen this turn (a first card, then any card-1 chain) stay set aside in the hand until the reveal, or until "Undo"
    public setChosenCards(cardIDs: number[]): void{
        for(let card of this.getCardDivs())
            card.classList.toggle(HandHandler.CHOSEN_CARD_CLASS, cardIDs.includes(parseInt(card.getAttribute('data-card-id'))));
    }

    //PlayCard, waiting for the others: every set-aside card (a first card and its card-1 chain, one choice) undoes the
    //choice when clicked. Only the cards whose state changes get their tooltip again, with or without the undo hint
    public setChosenCardsUndoable(isUndoable: boolean): void{
        for(let card of this.getCardDivs()){
            const wasUndoable = card.classList.contains(HandHandler.UNDOABLE_CHOSEN_CARD_CLASS);
            const undoable = isUndoable && card.classList.contains(HandHandler.CHOSEN_CARD_CLASS);
            if(undoable === wasUndoable)
                continue;

            card.classList.toggle(HandHandler.UNDOABLE_CHOSEN_CARD_CLASS, undoable);
            this.game.tooltipHandler?.updateCardTooltip(card);
        }
    }

    public isUndoableChosenCard(card: HTMLElement): boolean{ return card.classList.contains(HandHandler.UNDOABLE_CHOSEN_CARD_CLASS); }

    //Expert mode: an unplayable card was clicked. It shakes sideways (not with reduced motion) and "Can't play [card]" pops up on it
    private rejectCard(cardDiv: HTMLDivElement): void{
        const cardData = this.getCardData(parseInt(cardDiv.getAttribute('data-card-id')));
        if(!cardData)
            return;

        if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
            //restarted on a second click mid-shake. One-shot: removed once played, or once the rule stops applying (the interface locks)
            cardDiv.classList.remove(HandHandler.REJECTED_CARD_CLASS);
            void cardDiv.offsetWidth;
            cardDiv.style.setProperty('--card-reject-shake-duration', Game.CARD_REJECT_SHAKE_DURATION + 'ms');
            cardDiv.classList.add(HandHandler.REJECTED_CARD_CLASS);
            //a timeout too, in case the shake never starts (then neither event comes)
            const removeShake = () => {
                cardDiv.classList.remove(HandHandler.REJECTED_CARD_CLASS);
                cardDiv.removeEventListener('animationend', onShakeEvent);
                cardDiv.removeEventListener('animationcancel', onShakeEvent);
                clearTimeout(shakeTimeout);
            };
            const onShakeEvent = (event: AnimationEvent) => {
                if(event.target === cardDiv && event.animationName === 'rejected-hand-card-shake')
                    removeShake();
            };
            const shakeTimeout = setTimeout(removeShake, Game.CARD_REJECT_SHAKE_DURATION + 100);
            cardDiv.addEventListener('animationend', onShakeEvent);
            cardDiv.addEventListener('animationcancel', onShakeEvent);
        }

        this.showRejectedCardPopup(cardDiv, cardData);
    }

    //one popup at a time (a new rejection replaces it), fixed in <body> above the card (below it when there is no room above),
    //kept inside the window. It ignores the pointer, fades out in Game.REJECTED_CARD_POPUP_DURATION and is removed
    private showRejectedCardPopup(cardDiv: HTMLDivElement, cardData: RivieraCard): void{
        this.removeRejectedCardPopup();

        const popup = document.createElement('div');
        popup.id = HandHandler.REJECTED_CARD_POPUP_ID;
        popup.className = 'rejected-card-popup';
        popup.style.setProperty('--rejected-card-popup-duration', Game.REJECTED_CARD_POPUP_DURATION + 'ms');
        popup.innerHTML = _("Can't play ${card}").replace('${card}', this.game.getStatusCardIconHTML(cardData));
        document.body.appendChild(popup);

        const gap = HandHandler.REJECTED_CARD_POPUP_GAP;
        const cardRect = cardDiv.getBoundingClientRect();
        const popupRect = popup.getBoundingClientRect();
        const viewportWidth = document.documentElement.clientWidth;
        const viewportHeight = document.documentElement.clientHeight;

        let left = cardRect.left + (cardRect.width - popupRect.width) / 2;
        left = Math.max(gap, Math.min(left, viewportWidth - popupRect.width - gap));
        let top = cardRect.top - popupRect.height - gap;
        if(top < gap)
            top = cardRect.bottom + gap;
        top = Math.max(gap, Math.min(top, viewportHeight - popupRect.height - gap));

        popup.style.left = left + 'px';
        popup.style.top = top + 'px';

        this.rejectedCardPopupTimeout = setTimeout(() => this.removeRejectedCardPopup(), Game.REJECTED_CARD_POPUP_DURATION);
    }

    private removeRejectedCardPopup(): void{
        if(this.rejectedCardPopupTimeout !== null)
            clearTimeout(this.rejectedCardPopupTimeout);
        this.rejectedCardPopupTimeout = null;
        document.getElementById(HandHandler.REJECTED_CARD_POPUP_ID)?.remove();
    }

    //card 10 redraw: the discarded cards sweep off-screen up-left, then the drawn cards come in from off-screen up-left into
    //their sorted slots, dealt like a new hand. The hand is laid out once, in its final order, as the sweep starts, with the
    //drawn cards hidden in their slots. Resolves when the last drawn card has landed
    public async redrawCards(discardedCardIDs: number[], drawnCardsData: RivieraCard[]): Promise<void>{
        const discardedCards = discardedCardIDs.map(cardID => this.getCardDiv(cardID)).filter(card => card);
        const sweep = this.game.sweepCardsOffScreen(discardedCards, Game.REDRAW_SWEEP_DURATION, Game.REDRAW_SWEEP_STAGGER); //lifts the copies out, so the cards can go right away
        discardedCards.forEach(card => card.remove());

        this.handData = [...this.handData.filter(handCard => !discardedCardIDs.includes(handCard.card_id)), ...drawnCardsData];
        this.displayHand();

        const drawnCardIDs = drawnCardsData.map(cardData => cardData.card_id);
        const drawnCards = this.getCardDivs().filter(card => drawnCardIDs.includes(parseInt(card.getAttribute('data-card-id'))));
        drawnCards.forEach(card => card.style.visibility = 'hidden');

        await sweep;
        await this.dealIn(drawnCards, Game.REDRAW_DEAL_DURATION, Game.REDRAW_DEAL_STAGGER);
    }

    //card 10 swap: the cards I give fly from their slots onto the other player's board (boardRect, on screen) and fade out
    //there, the cards I get fly from it into their sorted slots, and the cards I keep slide from their old places to their
    //new ones. A card is Game.BOARD_CARD_SCALE of its full size on the board and full size in my hand. Every card is measured
    //before the hand changes, the hand is laid out once in its final order, then every move starts at the same time. Resolves
    //when the last one has landed
    public async swapCards(leavingCardIDs: number[], arrivingCardsData: RivieraCard[], boardRect: DOMRect): Promise<void>{
        const animate = this.game.bga.gameui.bgaAnimationsActive();

        const oldRects = new Map<number, DOMRect>();
        for(let card of this.getCardDivs())
            oldRects.set(parseInt(card.getAttribute('data-card-id')), card.getBoundingClientRect());

        const moves: Promise<void>[] = [];
        let landedCount = 0; //the cards I give land as a stack on the other player's avatar, each in front of the one before
        for(let cardID of leavingCardIDs){
            const card = this.getCardDiv(cardID);
            if(!card)
                continue;

            if(animate)
                moves.push(this.game.animateSlideAway(card, boardRect, Game.CARD_SLIDE_DURATION, { boardEnd: true, stackIndex: landedCount++, holdMs: Game.BOARD_ARRIVAL_HOLD, fadeOutMs: Game.SWAP_FADE_OUT_DURATION })); //places the copy on card before its first await,
            card.remove();                                                                            //so the card can go right away
        }

        this.handData = [...this.handData.filter(handCard => !leavingCardIDs.includes(handCard.card_id)), ...arrivingCardsData];
        for(let cardData of arrivingCardsData)
            this.insertCardToHand(cardData);
        for(let cardData of this.getSortedHandData()) //moves the cards I keep instead of recreating them, so they keep their tooltips
            this.cardsContainer.appendChild(this.getCardDiv(cardData.card_id));
        this.recomputeCardSpacing();

        if(animate){
            for(let card of this.getCardDivs()){
                const oldRect = oldRects.get(parseInt(card.getAttribute('data-card-id')));
                if(!oldRect)
                    moves.push(this.game.animateSlide(card, boardRect, null, Game.CARD_SLIDE_DURATION, { boardEnd: true }));
                else if(HandHandler.hasMoved(oldRect, card.getBoundingClientRect()))
                    moves.push(this.game.animateSlide(card, oldRect, null, Game.CARD_SLIDE_DURATION));
            }
        }

        await Promise.all(moves);
    }

    private static hasMoved(oldRect: DOMRect, newRect: DOMRect): boolean{
        return Math.abs(oldRect.left - newRect.left) > 0.5 || Math.abs(oldRect.top - newRect.top) > 0.5;
    }

    public getHandCardIDs(): number[]{ return this.handData.map(cardData => cardData.card_id); }

    //a revealed card of mine leaves the hand at once, its copy taking its place (PlayedColumnHandler.prepareCardIn), for the
    //reveal to slide into the column. Null when the card isn't in my hand: it goes straight into the column
    public prepareCardToColumn(cardData: PlayedCard, column: PlayedColumnHandler): PreparedSlide | null{
        this.handData = this.handData.filter(handCard => handCard.card_id !== cardData.card_id);

        const handCard = this.getCardDiv(cardData.card_id);
        if(!handCard){
            column.addCard(cardData);
            return null;
        }

        const prepared = column.prepareCardIn(cardData, handCard); //places the copy on handCard, so the hand card can go right away
        handCard.remove();
        this.recomputeCardSpacing();
        return prepared;
    }

    //a crash or a new round (with every column, in newRound) discards the whole hand: it sweeps off-screen up-left
    public async discardAll(durationMs: number = Game.CARD_SWEEP_DURATION, staggerMs: number = Game.CARD_SWEEP_STAGGER): Promise<void>{
        await this.sweepOutCards(durationMs, staggerMs);
    }

    //a new round's hand, dealt card by card (dealIn) once the previous round's cards have swept out (newRound). Any card
    //still in the hand sweeps out alongside the deal. Resolves when the last card has landed
    public async setHand(handData: RivieraCard[]): Promise<void>{
        const sweep = this.sweepOutCards(); //nothing left to sweep after newRound

        this.handData = handData;
        this.displayHand();

        await Promise.all([sweep, this.dealIn(this.getCardDivs())]);
    }

    //cards already laid out in their final slots are hidden, then a copy of each flies in, rightmost first,
    //staggerMs apart, and the real card shows when its copy lands, so no card moves during or after the deal.
    //Every card starts DEAL_X_OFFSET window widths to the left of its slot (more if that isn't off-screen) and up along
    //Game.CARD_SWEEP_ANGLE, read per card in case of a scroll. Resolves when the last one has landed
    private async dealIn(cards: HTMLDivElement[], durationMs: number = Game.CARD_DEAL_DURATION, staggerMs: number = Game.CARD_DEAL_STAGGER): Promise<void>{
        cards.forEach(card => card.style.visibility = 'hidden');

        const deals: Promise<void>[] = [];
        for(let i = cards.length - 1; i >= 0; i--){
            if(i < cards.length - 1)
                await this.game.bga.gameui.wait(staggerMs);

            const startRect = Game.getOffScreenUpLeftRect(cards[i].getBoundingClientRect(), window.innerWidth * HandHandler.DEAL_X_OFFSET);
            deals.push(this.game.animateSlide(cards[i], startRect, null, durationMs, { easing: Game.CARD_DEAL_EASING }));
        }

        await Promise.all(deals);
    }

    //every card in my hand sweeps off-screen up-left (Game.sweepCardsOffScreen) and the hand is emptied at once
    private async sweepOutCards(durationMs: number = Game.CARD_SWEEP_DURATION, staggerMs: number = Game.CARD_SWEEP_STAGGER): Promise<void>{
        const sweep = this.game.sweepCardsOffScreen(this.getCardDivs(), durationMs, staggerMs);
        this.removeAllCards();

        await sweep;
    }

    //every card leaves the hand at once, with no animation (a crash's cards have already tumbled out, Game.notif_crashAnimation)
    public removeAllCards(): void{
        this.handData = [];
        this.cardsContainer.innerHTML = '';
    }

    public getCardDivs(): HTMLDivElement[]{ return Array.from(this.cardsContainer.querySelectorAll('.a-card')) as HTMLDivElement[]; }
    private getCardDiv(cardID: number): HTMLDivElement{ return this.cardsContainer.querySelector(`.a-card[data-card-id="${cardID}"]`); }

    public getCardCount(): number{ return this.cardsContainer.querySelectorAll('.a-card').length; }

    //the hand keeps its height when it is empty (Game.scss), so emptying it never moves the layout; only once the game is
    //over with no card left for good is it hidden. Called on entering gameEnd (page load included) and with the end-game table
    public updateGameOverVisibility(): void{
        this.handContainer.classList.toggle(HandHandler.GAME_OVER_EMPTY_HAND_CLASS, this.game.isGameOver() && this.getCardCount() === 0);
    }
    public getHandContainer(): HTMLDivElement{ return this.handContainer; }
}

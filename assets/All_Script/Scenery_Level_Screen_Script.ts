import { _decorator, Button, Color, Component, director, EventTouch, Graphics, Label, Node, sp, tween, UIOpacity, UITransform, Vec2, Vec3 } from 'cc';
import { Unlock_Popup_Script } from './Unlock_Popup_Script';
import { Celebration } from './Celebration_Effects';
import { Global_Script } from './Global_Script';
import { Audio_Script } from './Audio_Script';
const { ccclass } = _decorator;

@ccclass('Scenery_Level_Screen_Script')
export class Scenery_Level_Screen_Script extends Component {

    step = 437;
    lastX = null;
    lastTheme = null;
    startTouchX = 0;
    themePrice = null;
    hasMoved = false;
    moveThreshold = 10;
    scrollMove = false;
    selectedTheme: Node = null;
    blockNode: Node = null;

    private _dragStartThemeX = 0;
    private _touchStartTarget: Node = null;

    start() {
        Audio_Script.instance.play("Select_a_Theme")

        let gameData = localStorage.getItem("gameData");
        let obj = JSON.parse(gameData);
        let unlockedThemesArray = obj.UnlockedThemes;

        if (unlockedThemesArray.length > 0) {
            unlockedThemesArray.forEach(theme => {
                let themeNode = this.node.getChildByPath(`ThemeNode/${theme}/ThemeNode`);
                themeNode.children[1].active = true;
                themeNode.children[0].active = false;
                themeNode.getChildByName("Lock").active = false;
                themeNode.getChildByName("Price_Label").active = false;
            });
        }

        this.addProgressBadges(obj);

        this.blockNode = this.node.getChildByName("BlockNode");
        this.selectedTheme = this.node.getChildByPath("ThemeNode/Theme_1/ThemeNode");
        this.showRememberedTheme();
        // Continuing from the main screen (main -> cars -> themes): the theme row glides in too
        if (Global_Script.playScrollEntry) {
            Celebration.scrollEntry(this.node.getChildByName("ThemeNode"), this.selectedTheme.parent, this.blockNode);
        }
        Global_Script.playScrollEntry = false;

        this.node.on(Node.EventType.TOUCH_START, this.touchStart, this);
        this.node.on(Node.EventType.TOUCH_MOVE, this.touchMove, this);
        this.node.on(Node.EventType.TOUCH_END, this.touchEnd, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this.touchCancel, this);
    }

    /** How many of a scene's 10 levels are done (saved by the Complete popup; older saves: from the next level). */
    static completedLevels(obj: any, theme: string): number {
        const saved = obj?.CompletedLevels?.[theme];
        if (typeof saved === "number") return Math.max(0, Math.min(10, saved));
        return Math.max(0, Math.min(10, (obj?.SublevelIndexes?.[theme] ?? 1) - 1));
    }

    /** Puts a progress badge (levels done out of 10) under every unlocked scene card. */
    private addProgressBadges(obj: any) {
        this.node.getChildByName("ThemeNode").children.forEach(slot => {
            const card = slot.getChildByName("ThemeNode");
            if (card && !card.getChildByName("Lock")?.active) this.addProgressBadge(card, obj);
        });
    }

    /**
     * A small dark pill just under a scene card's base: ten segments, gold for each level done, and "3/10"
     * (a gold "10/10" once all are done). Inside the card, so it grows and shrinks with it.
     */
    private addProgressBadge(card: Node, obj: any) {
        card.getChildByName("Progress_Badge")?.destroy();
        const theme = card.children[0].name;
        const done = Scenery_Level_Screen_Script.completedLevels(obj, theme);

        const badge = new Node("Progress_Badge");
        badge.layer = card.layer;
        badge.addComponent(UITransform);
        card.addChild(badge);
        // Tucked just under the front of the card's base
        badge.setPosition(0, -30, 0);

        // "3/10", in the game's font (made first: the pill is sized to fit it)
        const labelNode = new Node("Count");
        labelNode.layer = card.layer;
        labelNode.addComponent(UITransform).setAnchorPoint(0, 0.5);
        const label = labelNode.addComponent(Label);
        const style = this.node.getComponentInChildren(Label);
        if (style?.font) label.font = style.font;
        label.useSystemFont = !style?.font;
        label.fontSize = 24;
        label.lineHeight = 30;
        label.string = `${done}/10`;
        label.color = done >= 10 ? new Color(255, 214, 60, 255) : Color.WHITE;
        label.updateRenderData(true);
        const textW = labelNode.getComponent(UITransform).width;

        // The pill: segments, a gap, the count
        const pad = 16, segW = 11, gap = 4, segsW = 10 * segW + 9 * gap;
        const w = pad + segsW + 12 + textW + pad, h = 38, r = 19;
        badge.getComponent(UITransform).setContentSize(w, h);
        const g = badge.addComponent(Graphics);
        g.fillColor = new Color(0, 0, 0, 70);
        g.roundRect(-w / 2 + 2, -h / 2 - 4, w, h, r);
        g.fill();
        g.fillColor = new Color(40, 22, 70, 215);
        g.roundRect(-w / 2, -h / 2, w, h, r);
        g.fill();
        g.strokeColor = new Color(255, 255, 255, 120);
        g.lineWidth = 2;
        g.roundRect(-w / 2, -h / 2, w, h, r);
        g.stroke();
        const x0 = -w / 2 + pad;
        for (let i = 0; i < 10; i++) {
            g.fillColor = i < done ? new Color(255, 206, 40, 255) : new Color(255, 255, 255, 55);
            g.roundRect(x0 + i * (segW + gap), -8, segW, 16, 4);
            g.fill();
        }
        badge.addChild(labelNode);
        labelNode.setPosition(x0 + segsW + 12, 1, 0);
    }

    /** localStorage key of the last theme slot the player picked (e.g. "Theme_5"), so the screen opens on it. */
    private static readonly REMEMBERED_SLOT_KEY = "SelectedThemeSlot";

    /** Opens the carousel on the theme picked last time (instead of always the first one), without the move sounds. */
    private showRememberedTheme() {
        const slotName = localStorage.getItem(Scenery_Level_Screen_Script.REMEMBERED_SLOT_KEY);
        const container = this.node.getChildByName("ThemeNode");
        const slot = slotName ? container.getChildByName(slotName) : null;
        const firstSlot = container.getChildByName("Theme_1");
        if (!slot || !firstSlot || slot === firstSlot || !slot.getChildByName("ThemeNode")) return;

        // The scene opens with the first slot centred; centre the remembered one the same way
        const centreX = container.position.x + firstSlot.position.x;
        const targetX = Math.max(-2004, Math.min(2004, centreX - slot.position.x));
        container.setPosition(targetX, container.position.y, container.position.z);

        container.children.forEach(child => {
            const scale = child === slot ? 1 : 0.83;
            child.children[0]?.setScale(scale, scale, 1);
        });

        this.selectedTheme = slot.getChildByName("ThemeNode");
        // Already "on" this theme, so updateNavButtons doesn't play the move / theme name sounds
        this.lastX = targetX;
        this.lastTheme = this.selectedTheme;
        this.updateNavButtons(targetX);
    }

    private _getThemeSlotAtPosition(event: EventTouch): Node | null {
        let touchLoc = event.getUILocation();
        let touchWorld = new Vec3(touchLoc.x, touchLoc.y, 0);
        let themeContainerNode = this.node.getChildByName("ThemeNode");

        for (let i = 0; i < themeContainerNode.children.length; i++) {
            let slot = themeContainerNode.children[i];
            let ui = slot.getComponent(UITransform);
            if (!ui) continue;
            let bb = ui.getBoundingBoxToWorld();
            if (bb.contains(new Vec2(touchWorld.x, touchWorld.y))) {
                return slot;
            }
        }
        return null;
    }

    touchStart(event: EventTouch) {
        let Loc = event.getUILocation();
        let themeContainerNode = this.node.getChildByName("ThemeNode");
        let pos = this.node.getComponent(UITransform).convertToNodeSpaceAR(new Vec3(Loc.x, Loc.y, 0));

        if (!themeContainerNode.getComponent(UITransform).getBoundingBox().contains(new Vec2(pos.x, pos.y))) return;

        this.scrollMove = true;
        this.startTouchX = Loc.x;
        this.hasMoved = false;
        this._dragStartThemeX = themeContainerNode.position.x;

        this._touchStartTarget = this._getThemeSlotAtPosition(event);

        tween(themeContainerNode).stop();
        this.blockNode.active = false;
    }

    touchMove(event: EventTouch) {
        if (!this.scrollMove || this.blockNode.active) return;

        let deltaX = event.getUILocation().x - this.startTouchX;

        if (!this.hasMoved && Math.abs(deltaX) > this.moveThreshold) {
            this.hasMoved = true;
        }
        if (!this.hasMoved) return;

        let themeContainerNode = this.node.getChildByName("ThemeNode");
        let rawX = this._dragStartThemeX + deltaX;
        let clampedX = Math.max(-2004, Math.min(2004, rawX));
        let p = themeContainerNode.position.clone();
        themeContainerNode.setPosition(clampedX, p.y, p.z);

        this.updateThemeScales();
    }

    touchEnd(event: EventTouch) {
        if (!this.scrollMove) return;
        this.scrollMove = false;

        if (this.hasMoved) {
            this.snapClosestToCenter();
        } else {
            this._handleTap();
        }
    }

    touchCancel(event: EventTouch) {
        if (!this.scrollMove) return;
        this.scrollMove = false;
        if (this.hasMoved) this.snapClosestToCenter();
    }

    private _handleTap() {
        let tappedSlot = this._touchStartTarget;
        if (!tappedSlot) return;

        let themeContainerNode = this.node.getChildByName("ThemeNode");
        let tappedThemeNode = tappedSlot.getChildByName("ThemeNode");
        if (!tappedThemeNode) return;

        if (this.selectedTheme === tappedThemeNode) {
            tween(tappedThemeNode)
                .to(0.1, { scale: new Vec3(0.9, 0.9, 0.9) })
                .to(0.1, { scale: new Vec3(1, 1, 1) })
                .call(() => {
                    this.checkLocked(tappedThemeNode);
                })
                .start()
            return;
        }

        let parentUI = this.node.getComponent(UITransform);
        let localPos = parentUI.convertToNodeSpaceAR(tappedSlot.worldPosition);
        let currentPos = themeContainerNode.position.clone();
        let targetX = Math.max(-2004, Math.min(2004, currentPos.x - localPos.x));

        this.selectedTheme = tappedThemeNode;
        this.blockNode.active = true;

        themeContainerNode.children.forEach(child => {
            let scale = (child === tappedSlot) ? new Vec3(1, 1, 1) : new Vec3(0.83, 0.83, 1);
            tween(child.children[0]).to(0.3, { scale }).start();
        });

        tween(themeContainerNode)
            .to(0.3, { position: new Vec3(targetX, currentPos.y, currentPos.z) }, { easing: 'quadOut' })
            .call(() => {
                this.updateNavButtons(targetX);
                this.blockNode.active = false;
                this.hasMoved = false;
            })
            .start();
    }

    snapClosestToCenter() {
        let themeNode = this.node.getChildByName("ThemeNode");
        let parentUI = this.node.getComponent(UITransform);
        let closest: Node = null;
        let minDist = Infinity;

        themeNode.children.forEach(child => {
            let local = parentUI.convertToNodeSpaceAR(child.worldPosition);
            let dist = Math.abs(local.x);
            if (dist < minDist) { minDist = dist; closest = child; }
        });

        if (!closest) return;

        let localPos = parentUI.convertToNodeSpaceAR(closest.worldPosition);
        let currentPos = themeNode.position.clone();
        let targetX = Math.max(-2004, Math.min(2004, currentPos.x - localPos.x));

        this.selectedTheme = closest.getChildByName("ThemeNode");
        this.blockNode.active = true;

        themeNode.children.forEach(child => {
            let scale = (child === closest) ? new Vec3(1, 1, 1) : new Vec3(0.83, 0.83, 1);
            tween(child.children[0]).to(0.2, { scale }).start();
        });

        tween(themeNode)
            .to(0.25, { position: new Vec3(targetX, currentPos.y, currentPos.z) }, { easing: 'quadOut' })
            .call(() => {
                this.updateNavButtons(targetX);
                this.blockNode.active = false;
                this.hasMoved = false;
            })
            .start();
    }

    updateThemeScales() {
        let themeNode = this.node.getChildByName("ThemeNode");
        let parentUI = this.node.getComponent(UITransform);

        themeNode.children.forEach(child => {
            let local = parentUI.convertToNodeSpaceAR(child.worldPosition);
            let t = Math.max(0, 1 - Math.abs(local.x) / this.step);
            let s = 0.83 + 0.17 * t;
            child.children[0]?.setScale(s, s, 1);
        });
    }

    moveToNextCar() { this.moveCar(-this.step); }
    moveToPreviousCar() { this.moveCar(this.step); }

    moveCar(offset: number) {
        let themeNode = this.node.getChildByName("ThemeNode");
        let currentPos = themeNode.position.clone();
        this.blockNode.active = true;

        let targetX = Math.max(-2004, Math.min(2004, currentPos.x + offset));
        let targetChild = this.getTargetTheme(targetX);
        this.selectedTheme = targetChild.getChildByName("ThemeNode");

        themeNode.children.forEach(child => {
            let scale = (child === targetChild) ? new Vec3(1, 1, 1) : new Vec3(0.83, 0.83, 1);
            tween(child.children[0]).to(0.3, { scale }).start();
        });

        tween(themeNode)
            .to(0.3, { position: new Vec3(targetX, currentPos.y, currentPos.z) }, { easing: 'quadOut' })
            .call(() => {
                this.updateNavButtons(targetX);
                this.snapToCenter();
                this.blockNode.active = false;
            })
            .start();
    }

    getTargetTheme(targetX: number): Node {
        let themeNode = this.node.getChildByName("ThemeNode");
        let parentUI = this.node.getComponent(UITransform);
        let closest: Node = null;
        let minDist = Infinity;

        themeNode.children.forEach(child => {
            let futureWorld = child.worldPosition.clone();
            futureWorld.x += (targetX - themeNode.position.x);
            let local = parentUI.convertToNodeSpaceAR(futureWorld);
            let dist = Math.abs(local.x);
            if (dist < minDist) { minDist = dist; closest = child; }
        });
        return closest;
    }

    snapToCenter() {
        let middleNode = this.node.getChildByName("MiddleNode");
        let middleBB = middleNode.getComponent(UITransform).getBoundingBoxToWorld();
        let themeNode = this.node.getChildByName("ThemeNode");
        let parentUI = this.node.getComponent(UITransform);

        themeNode.children.forEach(child => {
            let childBB = child.getComponent(UITransform).getBoundingBoxToWorld();
            if (childBB.intersects(middleBB)) {
                let localPos = parentUI.convertToNodeSpaceAR(child.worldPosition);
                let currentPos = themeNode.position.clone();
                let targetX = Math.max(-2004, Math.min(2004, currentPos.x - localPos.x));
                tween(themeNode).to(0.15, { position: new Vec3(targetX, currentPos.y, currentPos.z) }).start();
            }
        });
    }

    updateNavButtons(targetX: number) {
        const prev = this.node.getChildByPath("Bottom_Panel/Previous");
        const next = this.node.getChildByPath("Bottom_Panel/Next");

        if (this.lastX && this.lastX === targetX) {

        } else {
            Audio_Script.instance.play("Select_Move")
        }

        if (this.lastTheme && this.lastTheme === this.selectedTheme) {

        } else {
            let thumbName = this.selectedTheme.children[0].name;
            Audio_Script.instance.play(thumbName)
        }

        this.lastX = targetX;
        this.lastTheme = this.selectedTheme;

        if (targetX >= 1991) {
            prev.getComponent(Button).enabled = false;
            tween(prev.getComponent(UIOpacity)).to(0.1, { opacity: 150 }).start();
        } else {
            prev.getComponent(Button).enabled = true;
            prev.getComponent(UIOpacity).opacity = 255;
        }

        if (targetX <= -1984) {
            next.getComponent(Button).enabled = false;
            tween(next.getComponent(UIOpacity)).to(0.1, { opacity: 150 }).start();
        } else {
            next.getComponent(Button).enabled = true;
            next.getComponent(UIOpacity).opacity = 255;
        }
    }

    checkLocked(themeNode: Node) {
        Audio_Script.instance.play("pop")

        if (themeNode.getChildByName("Lock").active) {
            let thumbName = this.selectedTheme.children[0].name;
            let price = this.selectedTheme.getChildByPath("Price_Label/Price").getComponent(Label).string;
            this.themePrice = price;

            this.node.getChildByName("Unlock_Popup").active = true;
            this.node.getChildByName("Unlock_Popup").getComponent(Unlock_Popup_Script).entryEffect(thumbName, "Theme", price);
        } else {
            let thumbName = this.selectedTheme.children[0].name;
            localStorage.setItem(Scenery_Level_Screen_Script.REMEMBERED_SLOT_KEY, this.selectedTheme.parent.name);
            director.loadScene("Loading_Scene");
            Global_Script.Current_Level = `${thumbName}_Scene`;
            Global_Script.ThemeName = thumbName;

            let obj = JSON.parse(localStorage.getItem("gameData"));
            Global_Script.level = obj.SublevelIndexes[Global_Script.ThemeName];
        }
    }

    selectButtonClick() {
        this.checkLocked(this.selectedTheme);
    }

    unlockCar() {
        let obj = JSON.parse(localStorage.getItem("gameData"));
        let unlockedThemesArray = obj.UnlockedThemes;

        let starCount = Number(obj.StarCount) || 0;
        let carPrice = Number(this.themePrice) || 0;

        if (starCount < this.themePrice) {
            this.node.getChildByName("Unlock_Popup").active = false;
            this.node.getChildByName("Insufficient_Stars").active = true;
        } else {
            this.blockNode.active = true;
            obj.StarCount = starCount - this.themePrice;

            this.node.getChildByPath("Unlock_Popup").getComponent(Unlock_Popup_Script).closeBtn();
            this.node.getChildByPath("Top_Panel/Star_Collect/Star_Count").getComponent(Label).string = obj.StarCount.toString();

            unlockedThemesArray.push(this.selectedTheme.parent.name);

            Audio_Script.instance.play("Unlock")

            // The grey scene is painted into colour, glossed and outlined in twinkles (see Celebration.unlockReveal)
            const card = this.selectedTheme;
            const grey = card.children[0], colour = card.children[1];
            Celebration.unlockReveal(this.node, card, grey, colour, () => { }, () => {
                this.blockNode.active = false;
                // Its levels badge (0/10) appears
                this.addProgressBadge(card, obj);
                const op = card.getChildByName("Progress_Badge")?.addComponent(UIOpacity);
                if (op) {
                    op.opacity = 0;
                    tween(op).to(0.4, { opacity: 255 }).start();
                }
            }, grey.name);

            localStorage.setItem("gameData", JSON.stringify(obj));
        }
    }

    closeInsufficientStarPopup() {
        this.node.getChildByName("Insufficient_Stars").active = false;
    }

    moreOfferBtnClick() {
        this.node.getChildByName("Insufficient_Stars").active = false;
        this.node.getChildByName("Shop").active = true;
    }
}
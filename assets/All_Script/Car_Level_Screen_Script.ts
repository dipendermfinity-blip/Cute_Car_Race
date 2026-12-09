import { _decorator, Button, Color, Component, director, EventTouch, Graphics, Label, Node, Prefab, resources, sp, Tween, tween, UIOpacity, UITransform, Vec2, Vec3, view, Widget } from 'cc';
import { Unlock_Popup_Script } from './Unlock_Popup_Script';
import { Celebration } from './Celebration_Effects';
import { Global_Script } from './Global_Script';
import { Audio_Script } from './Audio_Script';
import { getCarStatBars } from './Car_Physics_Config';
const { ccclass } = _decorator;

@ccclass('Car_Level_Screen_Scriprt')
export class Car_Level_Screen_Scriprt extends Component {

    step = 437;
    lastX = null;
    lastCar = null;
    startTouchX = 0;
    carPrice = null;
    hasMoved = false;
    moveThreshold = 10;
    scrollMove = false;
    selectedCar: Node = null;
    blockNode: Node = null;

    private _dragStartCarX = 0;
    /** Opened from the main screen (so the theme screen next also opens with its row gliding in). */
    private cameFromHome = false;
    private _touchStartTarget: Node = null;

    start() {
        Audio_Script.instance.play("Select_a_Car")

        let gameData = localStorage.getItem("gameData");
        let obj = JSON.parse(gameData);
        let unlockedCarArray = obj.UnlockedCars;

        if (unlockedCarArray.length > 0) {
            unlockedCarArray.forEach(car => {
                let carNode = this.node.getChildByPath(`CarNode/${car}/CarNode`);
                carNode.children[2].active = true;
                carNode.children[1].active = false;
                carNode.getChildByName("Lock").active = false;
                carNode.getChildByName("Price_Label").active = false;
                carNode.children[2].getChildByPath("Body/Skeleton").getComponent(sp.Skeleton).setAnimation(0, "Idle_EB", true);
            });
        }

        this.blockNode = this.node.getChildByName("BlockNode");
        this.selectedCar = this.node.getChildByPath("CarNode/Car_1/CarNode");
        this.showRememberedCar();
        // Coming from the main screen: the car row glides in and settles on the selected car
        this.cameFromHome = Global_Script.playScrollEntry;
        Global_Script.playScrollEntry = false;
        if (this.cameFromHome) {
            Celebration.scrollEntry(this.node.getChildByName("CarNode"), this.selectedCar.parent, this.blockNode);
        }

        this.createStatsPanel();
        this.layoutStatsPanels();
        this.showStats(this.selectedCar);
        // Again once the arrow buttons have settled at the screen's edges, and whenever the screen changes size
        this.scheduleOnce(() => this.layoutStatsPanels(), 0);
        view.on('canvas-resize', this.layoutStatsPanels, this);

        this.node.on(Node.EventType.TOUCH_START, this.touchStart, this);
        this.node.on(Node.EventType.TOUCH_MOVE, this.touchMove, this);
        this.node.on(Node.EventType.TOUCH_END, this.touchEnd, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this.touchCancel, this);

        resources.loadDir("Cars", Prefab, (err, prefabArray) => {
            if (err) { console.log("Error loading Cars", err); return; }
            if (prefabArray) { Global_Script.carArray = prefabArray; }
        });
    }

    /** localStorage key of the last car slot the player picked (e.g. "Car_4"), so the screen opens on it. */
    private static readonly REMEMBERED_SLOT_KEY = "SelectedCarSlot";

    /** Opens the carousel on the car picked last time (instead of always the first one), without the move sounds. */
    private showRememberedCar() {
        const slotName = localStorage.getItem(Car_Level_Screen_Scriprt.REMEMBERED_SLOT_KEY);
        const container = this.node.getChildByName("CarNode");
        const slot = slotName ? container.getChildByName(slotName) : null;
        const firstSlot = container.getChildByName("Car_1");
        if (!slot || !firstSlot || slot === firstSlot || !slot.getChildByName("CarNode")) return;

        // The scene opens with the first slot centred; centre the remembered one the same way
        const centreX = container.position.x + firstSlot.position.x;
        const targetX = Math.max(-2004, Math.min(2004, centreX - slot.position.x));
        container.setPosition(targetX, container.position.y, container.position.z);

        container.children.forEach(child => {
            const scale = child === slot ? 1 : 0.75;
            child.children[0]?.setScale(scale, scale, 1);
        });

        this.selectedCar = slot.getChildByName("CarNode");
        // Already "on" this car, so updateNavButtons doesn't play the move / car name sounds
        this.lastX = targetX;
        this.lastCar = this.selectedCar;
        this.updateNavButtons(targetX);
    }

    private _getCarSlotAtPosition(event: EventTouch): Node | null {
        let touchLoc = event.getUILocation();
        let touchWorld = new Vec3(touchLoc.x, touchLoc.y, 0);

        let carContainerNode = this.node.getChildByName("CarNode");

        for (let i = 0; i < carContainerNode.children.length; i++) {
            let slot = carContainerNode.children[i];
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
        let carContainerNode = this.node.getChildByName("CarNode");
        let pos = this.node.getComponent(UITransform).convertToNodeSpaceAR(new Vec3(Loc.x, Loc.y, 0));

        if (!carContainerNode.getComponent(UITransform).getBoundingBox().contains(new Vec2(pos.x, pos.y))) return;

        this.scrollMove = true;
        this.startTouchX = Loc.x;
        this.hasMoved = false;

        this._touchStartTarget = this._getCarSlotAtPosition(event);

        // Halt any slide / resize still running, so it can't keep resizing cars after the finger takes over
        this.stopCarTweens();
        this._dragStartCarX = carContainerNode.position.x;
        this.blockNode.active = false;
    }

    touchMove(event: EventTouch) {
        if (!this.scrollMove || this.blockNode.active) return;

        let deltaX = event.getUILocation().x - this.startTouchX;

        if (!this.hasMoved && Math.abs(deltaX) > this.moveThreshold) {
            this.hasMoved = true;
        }
        if (!this.hasMoved) return;

        let carContainerNode = this.node.getChildByName("CarNode");
        let rawX = this._dragStartCarX + deltaX;
        let clampedX = Math.max(-2004, Math.min(2004, rawX));
        let p = carContainerNode.position.clone();
        carContainerNode.setPosition(clampedX, p.y, p.z);

        this.updateCarScales();
    }

    touchEnd(event: EventTouch) {
        if (!this.scrollMove) return;
        this.scrollMove = false;

        if (this.hasMoved) {
            this.snapClosestToCenter();
        } else {
            this.handleTap();
        }
    }

    touchCancel(event: EventTouch) {
        if (!this.scrollMove) return;
        this.scrollMove = false;
        // Tweens were stopped on touch start, so always settle the row back on a car
        this.snapClosestToCenter();
    }


    handleTap() {
        let tappedSlot = this._touchStartTarget;
        let tappedCarNode = tappedSlot?.getChildByName("CarNode");
        // Tapped empty space: tweens were stopped on touch start, so settle the row back on a car
        if (!tappedCarNode) { this.snapClosestToCenter(); return; }

        let carContainerNode = this.node.getChildByName("CarNode");

        if (this.selectedCar === tappedCarNode) {
            // Settle the row exactly on this car (in case a slide was cut short) before the bounce
            let p = carContainerNode.position;
            carContainerNode.setPosition(this.centredX(tappedSlot), p.y, p.z);
            this.setCarScales(tappedSlot);
            tween(tappedCarNode)
                .to(0.1, { scale: new Vec3(0.9, 0.9, 0.9) })
                .to(0.1, { scale: new Vec3(1, 1, 1) })
                .call(() => {
                    this.checkLocked(tappedCarNode);
                })
                .start()

            return;
        }

        this.selectedCar = tappedCarNode;
        this.slideToCar(tappedSlot, 0.3);
    }

    snapClosestToCenter() {
        let carNode = this.node.getChildByName("CarNode");
        let parentUI = this.node.getComponent(UITransform);
        let closest: Node = null;
        let minDist = Infinity;

        carNode.children.forEach(child => {
            let local = parentUI.convertToNodeSpaceAR(child.worldPosition);
            let dist = Math.abs(local.x);
            if (dist < minDist) { minDist = dist; closest = child; }
        });

        if (!closest) return;

        this.selectedCar = closest.getChildByName("CarNode");
        this.slideToCar(closest, 0.25);
    }

    /** Sizes every car by its distance from the centre: full size in the middle, small one step away or more. */
    updateCarScales() {
        let carNode = this.node.getChildByName("CarNode");
        let parentUI = this.node.getComponent(UITransform);

        carNode.children.forEach(child => {
            let local = parentUI.convertToNodeSpaceAR(child.worldPosition);
            let t = Math.max(0, 1 - Math.abs(local.x) / this.step);
            let s = 0.75 + 0.25 * t;
            child.children[0]?.setScale(s, s, 1);
        });
    }

    /** Exact resting sizes: the centred car full size, every other car small. */
    private setCarScales(centreSlot: Node) {
        this.node.getChildByName("CarNode").children.forEach(child => {
            const s = child === centreSlot ? 1 : 0.75;
            child.children[0]?.setScale(s, s, 1);
        });
    }

    /** Stops every running slide of the row and every running resize of a car, so an old one can't overwrite a newer one. */
    private stopCarTweens() {
        const container = this.node.getChildByName("CarNode");
        Tween.stopAllByTarget(container);
        container.children.forEach(child => {
            if (child.children[0]) Tween.stopAllByTarget(child.children[0]);
        });
    }

    /** The row's x at which this slot sits in the middle of the screen. */
    private centredX(slot: Node): number {
        const container = this.node.getChildByName("CarNode");
        const local = this.node.getComponent(UITransform).convertToNodeSpaceAR(slot.worldPosition);
        return Math.max(-2004, Math.min(2004, container.position.x - local.x));
    }

    /**
     * Slides the row until the slot is centred. The cars are resized from their positions on every frame of the
     * slide (not by separate tweens), so only the centre car can ever end up big.
     */
    private slideToCar(slot: Node, duration: number) {
        this.stopCarTweens();
        const container = this.node.getChildByName("CarNode");
        const p = container.position.clone();
        const targetX = this.centredX(slot);
        this.blockNode.active = true;

        tween(container)
            .to(duration, { position: new Vec3(targetX, p.y, p.z) }, { easing: 'quadOut', onUpdate: () => this.updateCarScales() })
            .call(() => {
                this.setCarScales(slot);
                this.updateNavButtons(targetX);
                this.blockNode.active = false;
                this.hasMoved = false;
            })
            .start();
    }

    moveToNextCar() { this.moveCar(-this.step); }
    moveToPreviousCar() { this.moveCar(this.step); }

    moveCar(offset: number) {
        let carNode = this.node.getChildByName("CarNode");
        let targetX = Math.max(-2004, Math.min(2004, carNode.position.x + offset));
        let targetChild = this.getTargetCar(targetX);
        this.selectedCar = targetChild.getChildByName("CarNode");
        this.slideToCar(targetChild, 0.3);
    }

    getTargetCar(targetX: number): Node {
        let carNode = this.node.getChildByName("CarNode");
        let parentUI = this.node.getComponent(UITransform);
        let closest: Node = null;
        let minDist = Infinity;

        carNode.children.forEach(child => {
            let futureWorld = child.worldPosition.clone();
            futureWorld.x += (targetX - carNode.position.x);
            let local = parentUI.convertToNodeSpaceAR(futureWorld);
            let dist = Math.abs(local.x);
            if (dist < minDist) { minDist = dist; closest = child; }
        });
        return closest;
    }

    // ---- Car stats (Speed / Power / Grip / Flips) shown either side of the Select button ----

    private statRows: { key: string, pips: Graphics }[] = [];
    private statPanels: Node[] = [];
    /** Each panel's size to fit its gap (see layoutStatsPanels). */
    private statFit: number[] = [];
    /** A stats panel's background: its left edge (from the panel's origin) and width. */
    private static readonly STAT_PANEL_LEFT = -108;
    private static readonly STAT_PANEL_WIDTH = 250;
    private shownStatsFor: string = null;

    /** Builds two small panels in the free space left and right of the Select button. */
    createStatsPanel() {
        const bottom = this.node.getChildByName("Bottom_Panel");
        if (!bottom) return;
        const style = this.node.getChildByPath("Top_Panel/Select_Label")?.getComponent(Label) ?? null;

        const sides = [
            { x: -340, rows: [["speed", "Speed"], ["power", "Power"]] },
            { x: 340, rows: [["grip", "Grip"], ["flips", "Flips"]] },
        ];

        for (const side of sides) {
            const panel = new Node("Car_Stats");
            panel.layer = bottom.layer;
            bottom.addChild(panel);
            panel.setPosition(side.x, 2, 0);
            this.statPanels.push(panel);

            const bg = panel.addComponent(Graphics);
            bg.fillColor = new Color(0, 0, 0, 90);
            // Just around its contents: the titles (right-aligned to x -15) and the five bars (x 0 to 125)
            bg.roundRect(Car_Level_Screen_Scriprt.STAT_PANEL_LEFT, -46, Car_Level_Screen_Scriprt.STAT_PANEL_WIDTH, 92, 18);
            bg.fill();

            side.rows.forEach(([key, title], i) => {
                const y = 20 - i * 40;

                const labelNode = new Node(`${title}_Label`);
                labelNode.layer = bottom.layer;
                panel.addChild(labelNode);
                labelNode.getComponent(UITransform) ?? labelNode.addComponent(UITransform);
                labelNode.getComponent(UITransform).setAnchorPoint(1, 0.5);
                labelNode.setPosition(-15, y, 0);
                const label = labelNode.addComponent(Label);
                if (style && style.font) label.font = style.font;
                label.useSystemFont = style ? style.useSystemFont : true;
                label.fontSize = 26;
                label.lineHeight = 32;
                label.string = title;
                label.horizontalAlign = Label.HorizontalAlign.RIGHT;
                label.overflow = Label.Overflow.NONE;
                label.color = Color.WHITE;
                label.enableOutline = true;
                label.outlineColor = new Color(0, 143, 255, 255);
                label.outlineWidth = 2;

                const pipNode = new Node(`${title}_Bars`);
                pipNode.layer = bottom.layer;
                panel.addChild(pipNode);
                pipNode.setPosition(0, y, 0);
                const pips = pipNode.addComponent(Graphics);
                this.statRows.push({ key, pips });
            });
        }
    }

    onDestroy() {
        view.off('canvas-resize', this.layoutStatsPanels, this);
    }

    /**
     * Puts each stats panel in the middle of the gap between the Select button and the arrow button on its side,
     * shrinking it if the gap is narrower than the panel. The arrows sit at the screen's edges, so on narrower
     * screens (a 16:10 tablet) they come in towards the middle and a fixed position would overlap them.
     */
    layoutStatsPanels() {
        const bottom = this.node.getChildByName("Bottom_Panel");
        const select = bottom?.getChildByName("Select");
        if (!bottom || !select || this.statPanels.length < 2) return;
        const tr = bottom.getComponent(UITransform);
        // Each node's left and right edges, in the bottom panel's space
        const edges = (n: Node): [number, number] => {
            n.getComponent(Widget)?.updateAlignment();
            const b = n.getComponent(UITransform).getBoundingBoxToWorld();
            return [tr.convertToNodeSpaceAR(new Vec3(b.xMin, 0, 0)).x, tr.convertToNodeSpaceAR(new Vec3(b.xMax, 0, 0)).x];
        };
        const [selL, selR] = edges(select);
        const margin = 16;
        const gaps: [number, number][] = [];
        const prev = bottom.getChildByName("Previous"), next = bottom.getChildByName("Next");
        gaps.push([prev ? edges(prev)[1] + margin : -view.getVisibleSize().width / 2, selL - margin]);
        gaps.push([selR + margin, next ? edges(next)[0] - margin : view.getVisibleSize().width / 2]);
        this.statPanels.forEach((panel, i) => {
            const [a, b] = gaps[i];
            const W = Car_Level_Screen_Scriprt.STAT_PANEL_WIDTH, left = Car_Level_Screen_Scriprt.STAT_PANEL_LEFT;
            const fit = Math.max(0.5, Math.min(1, (b - a) / W));
            this.statFit[i] = fit;
            Tween.stopAllByTarget(panel);
            // The background centred in the gap (it isn't centred on the panel's origin)
            panel.setPosition((a + b) / 2 - (left + W / 2) * fit, panel.position.y, 0);
            panel.setScale(fit, fit, 1);
        });
    }

    /** Fills the bars for the car in the middle of the carousel (locked cars too, to show what they'd give). */
    showStats(carNode: Node) {
        if (!carNode || this.statRows.length === 0) return;
        const animal = carNode.children[1]?.name;
        if (!animal || animal === this.shownStatsFor) return;
        this.shownStatsFor = animal;

        const bars = getCarStatBars(animal);
        const filled = new Color(255, 196, 0, 255);
        const filledEdge = new Color(200, 90, 0, 255);
        const empty = new Color(255, 255, 255, 70);

        for (const row of this.statRows) {
            const value = bars[row.key] as number;
            const g = row.pips;
            g.clear();
            for (let i = 0; i < 5; i++) {
                g.lineWidth = 2;
                g.fillColor = i < value ? filled : empty;
                g.strokeColor = i < value ? filledEdge : empty;
                g.roundRect(i * 26, -9, 21, 18, 5);
                g.fill();
                g.stroke();
            }
        }

        // Small pop so the change is noticeable (around each panel's fitted size)
        this.statPanels.forEach((panel, i) => {
            const fit = this.statFit[i] ?? 1;
            Tween.stopAllByTarget(panel);
            panel.setScale(fit * 0.92, fit * 0.92, 1);
            tween(panel).to(0.15, { scale: new Vec3(fit, fit, 1) }, { easing: "backOut" }).start();
        });
    }

    updateNavButtons(targetX: number) {
        const prev = this.node.getChildByPath("Bottom_Panel/Previous");
        const next = this.node.getChildByPath("Bottom_Panel/Next");

        if (this.lastX && this.lastX === targetX) {

        } else {
            Audio_Script.instance.play("Select_Move")
        }

        if (this.lastCar && this.lastCar === this.selectedCar) {

        } else {
            let thumbName = this.selectedCar.children[1].name;
            Audio_Script.instance.play(thumbName)
        }

        this.lastX = targetX;
        this.lastCar = this.selectedCar;
        this.showStats(this.selectedCar);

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

    checkLocked(carNode: Node) {
        Audio_Script.instance.play("pop")

        if (carNode.getChildByName("Lock").active) {
            let thumbName = this.selectedCar.children[1].name;
            let price = this.selectedCar.getChildByPath("Price_Label/Price").getComponent(Label).string;
            this.carPrice = price;

            this.node.getChildByName("Unlock_Popup").active = true;
            this.node.getChildByName("Unlock_Popup").getComponent(Unlock_Popup_Script).entryEffect(thumbName, "Car", price);
        } else {
            Global_Script.selectedCar = this.selectedCar.children[1].name;
            localStorage.setItem(Car_Level_Screen_Scriprt.REMEMBERED_SLOT_KEY, this.selectedCar.parent.name);
            // On from the main screen's journey: the theme screen opens with its entry too
            Global_Script.playScrollEntry = this.cameFromHome;
            director.loadScene("Scenery_Level_Screen");
            Global_Script.Current_Level = "Scenery_Level_Screen";
        }
    }

    selectButtonClick() {
        this.checkLocked(this.selectedCar);
    }

    unlockCar() {
        let obj = JSON.parse(localStorage.getItem("gameData"));
        let unlockedCarArray = obj.UnlockedCars;

        let starCount = Number(obj.StarCount) || 0;
        let carPrice = Number(this.carPrice) || 0;

        if (starCount < carPrice) {
            this.node.getChildByName("Unlock_Popup").active = false;
            this.node.getChildByName("Insufficient_Stars").active = true;
        } else {
            this.blockNode.active = true;
            obj.StarCount = starCount - this.carPrice;
            this.node.getChildByPath("Unlock_Popup").getComponent(Unlock_Popup_Script).closeBtn();
            this.node.getChildByPath("Top_Panel/Star_Collect/Star_Count").getComponent(Label).string = obj.StarCount.toString();

            unlockedCarArray.push(this.selectedCar.parent.name);

            Audio_Script.instance.play("Unlock")

            // The grey car is painted into colour, glossed and outlined in twinkles (see Celebration.unlockReveal)
            const card = this.selectedCar;
            const grey = card.children[1], colour = card.children[2];
            Celebration.unlockReveal(this.node, card, grey, colour, () => {
                colour.getChildByPath("Body/Skeleton").getComponent(sp.Skeleton).setAnimation(0, "Idle_EB", true);
            }, () => {
                this.blockNode.active = false;
            }, grey.name);

            localStorage.setItem("gameData", JSON.stringify(obj));
        }
    }
}
import { _decorator, Component, director, EventTouch, Label, Node, randomRangeInt, RigidBody2D, sp, SpriteFrame, tween, UITransform, Vec2, Vec3, Widget } from 'cc';
import { WorldTime } from './World_Time';
import { Global_Script } from './Global_Script';
const { ccclass, property } = _decorator;

@ccclass('UI_Script')
export class UI_Script extends Component {

    @property(Node) car: Node = null;
    /** First-time tutorial: the hand that taps the driving buttons, and the arrow pointing things out. */
    @property(SpriteFrame) hintHand: SpriteFrame = null;
    @property(SpriteFrame) hintArrow: SpriteFrame = null;

    jumpBtn: Node;
    reverseBtn: Node;
    accelerateBtn: Node;

    startCarX: number = 0;
    carSkeleton: sp.Skeleton = null;
    /** The driver's animation to change to as soon as the world moves. */
    private driverNext: "Idle_EB" | "Run" = null;

    isReversing = false;
    isAccelerating = false;

    activeTouches: Map<number, Node> = new Map();

    protected onLoad(): void {
        this.node.parent.children.forEach(child => {
            if (child.name.includes("_Car")) {
                this.car = child.getChildByName("Body");
            }
        })

        this.node.getComponent(Widget).target = this.node.parent;
        this.node.getComponent(Widget).updateAlignment()

        this.node.children.forEach(child => {
            if (child.getComponent(Widget)) {
                child.getComponent(Widget).target = this.node.parent;
                child.getComponent(Widget).updateAlignment()
            }
        })
    }

    start() {
        this.node.on(Node.EventType.TOUCH_START, this.touchStart, this);
        this.node.on(Node.EventType.TOUCH_END, this.touchEnd, this);
        this.node.on(Node.EventType.TOUCH_CANCEL, this.touchEnd, this);

        this.carSkeleton = this.car.children[0].getComponent(sp.Skeleton)
        this.carSkeleton.setAnimation(0, "Idle_EB", true)

        this.startCarX = Global_Script.startCarX;

        this.node.getChildByPath("Progress_Bar/Level_Count").getComponent(Label).string = `${Global_Script.level}`;

        this.jumpBtn = this.node.getChildByName("Jump");
        this.reverseBtn = this.node.getChildByName("Reverse_Btn");
        this.accelerateBtn = this.node.getChildByName("Accelerate_Btn");
    }

    touchStart(event: EventTouch) {
        const touchID = event.getID();

        let Loc = event.getUILocation();

        let btn: Node = null;

        if (this.accelerateBtn.getComponent(UITransform).getBoundingBoxToWorld().contains(new Vec2(Loc.x, Loc.y))) {
            btn = this.accelerateBtn;
        }

        if (this.reverseBtn.getComponent(UITransform).getBoundingBoxToWorld().contains(new Vec2(Loc.x, Loc.y))) {
            btn = this.reverseBtn;
        }

        if (this.jumpBtn.getComponent(UITransform).getBoundingBoxToWorld().contains(new Vec2(Loc.x, Loc.y))) {
            btn = this.jumpBtn;
        }

        if (btn) {
            this.activeTouches.set(touchID, btn);
            Global_Script.onDriveButton?.(btn === this.jumpBtn ? 'jump' : btn === this.reverseBtn ? 'brake' : 'race');

            tween(btn)
                .to(0.1, { scale: new Vec3(0.7, 0.7, 0.7) })
                .start();

            if (btn === this.jumpBtn) {
                // Applied by TerrainManager when the wheels are on the ground
                Global_Script.jumpRequested = true;

                return;
            }

            this.applyCurrentInput();
        }
    }

    touchEnd(event: EventTouch) {
        const touchID = event.getID();
        const btn = this.activeTouches.get(touchID);

        if (!btn) return;

        if (btn === this.accelerateBtn || btn === this.reverseBtn) {
            if (btn === this.accelerateBtn) this.isAccelerating = false;
            if (btn === this.reverseBtn) this.isReversing = false;
        }

        tween(btn)
            .to(0.1, { scale: new Vec3(0.8, 0.8, 0.8) })
            .start();

        this.activeTouches.delete(touchID);

        this.applyCurrentInput();

        this.showDriver("Idle_EB");
    }

    /**
     * The driver's animation for what the buttons are doing. While the world stands still (the tutorial waiting for a
     * tap) the change waits until it moves again: the still car would jump to another pose.
     */
    private showDriver(name: "Idle_EB" | "Run") {
        this.driverNext = name;
        this.applyDriver();
    }

    private applyDriver() {
        const next = this.driverNext;
        if (!next || WorldTime.frozen) return;
        this.driverNext = null;
        // (Driving doesn't cut short a happy or sad moment)
        const idle = this.carSkeleton.getCurrent(0).animation.name === "Idle_EB";
        if (idle === (next === "Run")) this.carSkeleton.setAnimation(0, next, true);
    }

    update() {
        this.applyDriver();
    }

    /** Sets the drive input from the buttons being held; TerrainManager applies the physics. */
    applyCurrentInput() {
        let accelerate = false;
        let reverse = false;

        this.activeTouches.forEach((btn) => {
            if (btn === this.accelerateBtn) accelerate = true;
            if (btn === this.reverseBtn) reverse = true;
        });

        // isBraking is worked out by TerrainManager from the pedal and the car's direction

        if (reverse) {
            const carX = this.car.worldPosition.x;
            const atStartLimit = carX <= this.startCarX;

            if (atStartLimit) {
                Global_Script.driveInput = 0;
                return;
            }

            this.showDriver("Run");

            if (!this.isReversing) {
                this.isReversing = true;
                this.isAccelerating = false;
            }

            Global_Script.driveInput = -1;

        } else if (accelerate) {
            this.showDriver("Run");

            if (!this.isAccelerating) {
                this.isAccelerating = true;
                this.isReversing = false;
            }

            Global_Script.driveInput = 1;

        } else {
            Global_Script.driveInput = 0;
        }
    }
}
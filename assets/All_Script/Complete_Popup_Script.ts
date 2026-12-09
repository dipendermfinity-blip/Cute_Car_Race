import { _decorator, Component, director, Label, Node, ParticleSystem2D, RigidBody2D, tween, UIOpacity, UITransform, Vec3, macro } from 'cc';
import { Global_Script } from './Global_Script';
import { Audio_Script } from './Audio_Script';
import { Celebration } from './Celebration_Effects';
import { HitBurst } from './Hit_Effects';
const { ccclass, property } = _decorator;

@ccclass('Complete_Popup_Script')
export class Complete_Popup_Script extends Component {

    start() {
        // Save progress as soon as the level is complete, so leaving with Level/Home (not Next) still unlocks the next level
        this.saveNextLevel()

        Audio_Script.instance.StopAll()
        Audio_Script.instance.play("Tool_In_Sound")

        tween(this.node.getChildByName("Black_Screen").getComponent(UIOpacity))
            .to(0.3, { opacity: 255 })
            .start()

        tween(this.node.getChildByName("Popup"))
            .to(0.3, { position: new Vec3(0, 0, 0) }, { easing: "backOut" })
            .start()

        tween(this.node.getChildByPath("Popup/Popup_Spine/Tyre_1"))
            .to(0.3, { eulerAngles: new Vec3(0, 0, -360) }, { easing: "backOut" })
            .start()

        tween(this.node.getChildByPath("Popup/Popup_Spine/Tyre_2"))
            .to(0.3, { eulerAngles: new Vec3(0, 0, -360) }, { easing: "backOut" })
            .call(() => {
                Audio_Script.instance.play("yay")
                this.startParty();

                this.schedule(() => {
                    for (let i = 1; i <= 4; i++) {
                        this.scheduleOnce(() => {
                            this.node.getChildByName(`Blast_Particle_${i}`).children.forEach(child => {
                                child.getComponent(ParticleSystem2D).resetSystem()
                            })
                        }, i * 0.3)
                    }
                }, 1.5, Infinity, 0.1)

                for (let i = 1; i <= 3; i++) {
                    let star = this.node.getChildByPath(`Popup/Popup_Spine/Popup_Back/Star_${i}`);
                    tween(star)
                        .delay(i * 0.1)
                        .call(() => {
                            Audio_Script.instance.play("Entry_Pop")
                            this.starShine(star);
                        })
                        .to(0.3, { scale: new Vec3(1, 1, 1), eulerAngles: new Vec3(0, 0, 0) })
                        .sequence(
                            tween().to(0.8, { scale: new Vec3(0.95, 0.95, 1) })
                                .to(0.8, { scale: new Vec3(1, 1, 1) })
                        )
                        .repeatForever()
                        .start()
                }

                this.node.getChildByPath("Popup/Popup_Spine/Buttons").children.forEach((button, index) => {
                    tween(button)
                        .delay(index * 0.1)
                        .to(0.3, { scale: new Vec3(1, 1, 1) }, { easing: "backOut" })
                        // Next invites you on: it keeps gently scaling in and out
                        .call(() => { if (button.name === "Next") Celebration.pulse(button); })
                        .start()
                })
            })
            .start()
    }

    /** Confetti cannons and rain in front of the popup, fireworks going off behind it. */
    private startParty() {
        const fireworks = new Node("Fireworks");
        fireworks.layer = this.node.layer;
        fireworks.addComponent(UITransform);
        // Just above the dark backdrop, below the popup
        this.node.insertChild(fireworks, this.node.getChildByName("Black_Screen").getSiblingIndex() + 1);

        Celebration.confettiCannons(this.node, 70).rain(4, 40);

        const later = (fn: () => void, delay: number) => this.scheduleOnce(fn, delay);
        Celebration.fireworkShow(fireworks, 6, 0.4, 1.2, later);
        // ...and a couple more every few seconds while the popup is open
        this.schedule(() => Celebration.fireworkShow(fireworks, 2, 0.6, 1.2, later), 2.4, macro.REPEAT_FOREVER, 2.6);
    }

    /** Rays and twinkles behind a star as it pops onto the popup. */
    private starShine(star: Node) {
        if (!star?.isValid) return;
        Celebration.starPop(star.parent, star.getWorldPosition());
        // starPop's effect is the newest child: put it just behind the star
        const fx = star.parent.children[star.parent.children.length - 1];
        if (fx?.getComponent(HitBurst)) fx.setSiblingIndex(star.getSiblingIndex());
    }

    replayBtn() {
        Audio_Script.instance.StopAll()
        this.unscheduleAllCallbacks()

        Audio_Script.instance.play("pop")

        Global_Script.isGameFinished = false;
        Global_Script.endFlatStartX = 0;
        director.loadScene("Loading_Scene")
    }

    nextBtn() {
        Audio_Script.instance.StopAll()
        this.unscheduleAllCallbacks()

        Audio_Script.instance.play("pop")

        Global_Script.isGameFinished = false;
        Global_Script.endFlatStartX = 0;

        Global_Script.level = this.getNextLevel();

        director.loadScene("Loading_Scene")
    }

    getNextLevel(): number {
        return Global_Script.level === 10 ? 1 : Global_Script.level + 1;
    }

    saveNextLevel() {
        let gameData = localStorage.getItem("gameData")
        let obj = JSON.parse(gameData)
        let subLevelObject = obj.SublevelIndexes;
        let levelName = Global_Script.ThemeName;

        subLevelObject[levelName] = this.getNextLevel();
        obj.SublevelIndexes = subLevelObject;

        // How many of the scene's 10 levels are done (the scene cards show it). The next level wraps back to 1
        // after the 10th, so the furthest level completed is kept on its own.
        const completed = obj.CompletedLevels || {};
        const before = completed[levelName] ?? Math.max(0, (subLevelObject[levelName] ?? 1) - 1);
        completed[levelName] = Math.min(10, Math.max(before, Global_Script.level));
        obj.CompletedLevels = completed;

        localStorage.setItem("gameData", JSON.stringify(obj))
    }

    levelBtn() {
        Audio_Script.instance.StopAll()
        this.unscheduleAllCallbacks()

        Audio_Script.instance.play("pop")

        Global_Script.isGameFinished = false;
        Global_Script.endFlatStartX = 0;

        director.loadScene("Loading_Scene")
        Global_Script.Current_Level = "Scenery_Level_Screen"
    }
}
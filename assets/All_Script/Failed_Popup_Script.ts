import { _decorator, Component, director, Node, SpriteFrame, tween, UIOpacity, Vec3 } from 'cc';
import { Global_Script } from './Global_Script';
import { Audio_Script } from './Audio_Script';
import { Celebration } from './Celebration_Effects';
const { ccclass, property } = _decorator;

@ccclass('Failed_Popup_Script')
export class Failed_Popup_Script extends Component {
    /** The sad rain cloud picture for the clouds around the popup (Common_Data/Sad_Rain_Cloud). */
    @property(SpriteFrame) sadCloud: SpriteFrame = null;

    start() {
        // The rain and thunder from the finish line carry on into the popup
        Audio_Script.instance.StopAll(Celebration.WEATHER_SOUNDS)
        Audio_Script.instance.play("Game_Fail")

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
                // Sad rain clouds on both sides, just above the dark backdrop
                Celebration.failPopupClouds(this.node, this.node.getChildByName("Black_Screen").getSiblingIndex() + 1, this.sadCloud);

                for (let i = 1; i <= 3; i++) {
                    let star = this.node.getChildByPath(`Popup/Popup_Spine/Popup_Back/Star_${i}`);
                    tween(star)
                        .delay(i * 0.1)
                        .call(() => Audio_Script.instance.play("Entry_Pop"))
                        .to(0.3, { scale: new Vec3(1, 1, 1), eulerAngles: new Vec3(0, 0, 0) })
                        // Lands with a dusty thud that jolts the popup
                        .call(() => this.thud(star))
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
                        // Replay invites another go: it keeps gently scaling in and out
                        .call(() => { if (button.name === "Replay") Celebration.pulse(button); })
                        .start()
                })
            })
            .start()
    }

    private thud(star: Node) {
        if (!star?.isValid) return;
        Celebration.thud(this.node, star.getWorldPosition());
        const popup = this.node.getChildByName("Popup");
        tween(popup)
            .to(0.04, { position: new Vec3(0, -7, 0) })
            .to(0.05, { position: new Vec3(0, 3, 0) })
            .to(0.05, { position: new Vec3(0, 0, 0) })
            .start();
    }

    replayBtn() {
        Audio_Script.instance.play("pop")
        Global_Script.isGameFinished = false;
        Global_Script.endFlatStartX = 0;
        director.loadScene("Loading_Scene")
    }

    levelBtn() {
        Audio_Script.instance.play("pop")
        Global_Script.isGameFinished = false;
        Global_Script.endFlatStartX = 0;
        director.loadScene("Loading_Scene")
        Global_Script.Current_Level = "Scenery_Level_Screen"
    }
}
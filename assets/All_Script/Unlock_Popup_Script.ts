import { _decorator, Component, game, Label, Node, ParticleSystem2D, sp, Tween, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { Car_Level_Screen_Scriprt } from './Car_Level_Screen_Script';
import { Scenery_Level_Screen_Script } from './Scenery_Level_Screen_Script';
import { GoogleAdMob } from './GoogleAdMob';
import { Global_Script } from './Global_Script';
import { Audio_Script } from './Audio_Script';
import { FxTextures } from './Fx_Textures';
const { ccclass, property } = _decorator;

/** A line about each scene, shown in the popup when unlocking it. */
const SCENE_DESCRIPTIONS: { [scene: string]: string } = {
    Nature: "Sunny green hills and fresh fruit to collect!",
    Snow: "Slippery snowy slopes with snowmen and icy trees!",
    Beach: "Fly off the ramps over the watery trenches!",
    Jungle: "Jump over the sticky mud deep in the green jungle!",
    Night: "A starry night ride through the quiet pine forest!",
    Space: "Float through low gravity on a far-away planet!",
    Dunes: "Desert winds gust over the huge dunes. Time your jumps with them!",
    Undersea: "Float along the ocean floor and ride the bubble vents up high!",
    Volcano: "Ramps launch you over lava trenches. Fall in and you'll crawl out slowly!",
    Cave: "The cave rumbles and rocks fall! Speed up or brake to dodge them.",
};

@ccclass('Unlock_Popup_Script')
export class Unlock_Popup_Script extends Component {

    itemType = null;
    starParticle: Node = null;
    /** The popup's own line ("Unlock a New Car"), kept to put back when it shows a car. */
    private defaultLine: { text: string; size: number; lineHeight: number; overflow: number; width: number; height: number; wrap: boolean; pos: Vec3 } = null;

    start() {
        game.on("afterWatchAD", this.afterWatchAD, this)
    }

    entryEffect(thumbName, itemType, price = "25") {
        // Ready the unlock effect's pictures while the popup opens, so tapping Buy doesn't hitch
        FxTextures.prewarm();

        this.node.getChildByPath("Popup/ItemNode").children.forEach(child => {
            Tween.stopAllByTarget(child)
            child.active = false;
        })

        this.node.getChildByName("Popup").children.forEach((child, index) => {
            Tween.stopAllByTarget(child)
            child.setScale(0, 0, 0)
            child.active = false;
        })

        this.node.getChildByPath(`Popup/ItemNode/${thumbName}`).active = true;
        this.itemType = itemType;

        if (itemType === "Car") {
            this.node.getChildByPath(`Popup/ItemNode/${thumbName}/Body/Skeleton`).getComponent(sp.Skeleton).setAnimation(0, "Idle_EB", true)
        }

        if (price) {
            this.node.getChildByPath("Popup/Buy/Label_2").getComponent(Label).string = price;
        }

        this.showLine(itemType === "Theme" ? SCENE_DESCRIPTIONS[thumbName] : null);


        tween(this.node.getChildByName("Black_Screen").getComponent(UIOpacity))
            .to(0.2, { opacity: 255 })
            .start()

        tween(this.node.getChildByName("Popup"))
            .to(0.3, { scale: new Vec3(1, 1, 1) }, { easing: "backOut" })
            .call(() => {
                this.node.getChildByName("Popup").children.forEach((child, index) => {
                    Tween.stopAllByTarget(child)
                    child.setScale(0, 0, 0)
                    child.active = true;

                    tween(child)
                        .delay(index * 0.1)
                        .to(0.3, { scale: new Vec3(1, 1, 1) }, { easing: "backOut" })
                        .start()
                })
            })
            .start()
    }

    /**
     * The line under the picture: a scene's description, or the popup's own line. A description is wrapped into
     * the gap between the picture and the buttons (at most two lines' height there), and its letters shrink if it
     * needs more, so it never runs up over the picture or down onto the buttons.
     */
    private showLine(description: string | null) {
        const label = this.node.getChildByPath("Popup/Select_Label")?.getComponent(Label);
        if (!label) return;
        const tr = label.node.getComponent(UITransform);
        if (!this.defaultLine) {
            this.defaultLine = { text: label.string, size: label.fontSize, lineHeight: label.lineHeight, overflow: label.overflow, width: tr.width, height: tr.height,
                wrap: label.enableWrapText, pos: label.node.position.clone() };
        }
        const d = this.defaultLine;
        if (description) {
            // (The gap: from the picture's frame, about y -52, down to the buttons' tops, about y -120)
            label.overflow = Label.Overflow.SHRINK;
            label.enableWrapText = true;
            tr.setContentSize(372, 62);
            label.node.setPosition(0, -86, d.pos.z);
            label.fontSize = 22;
            label.lineHeight = 27;
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            label.string = description;
        } else {
            label.overflow = d.overflow;
            label.enableWrapText = d.wrap;
            label.node.setPosition(d.pos);
            label.fontSize = d.size;
            label.lineHeight = d.lineHeight;
            label.string = d.text;
            tr.setContentSize(d.width, d.height);
        }
    }

    closeBtn() {
        Audio_Script.instance.play("pop")

        tween(this.node.getChildByName("Black_Screen").getComponent(UIOpacity))
            .to(0.2, { opacity: 0 })
            .start()

        tween(this.node.getChildByName("Popup"))
            .to(0.2, { scale: new Vec3(0, 0, 0) }, { easing: "backIn" })
            .call(() => {
                this.node.active = false;
            })
            .start()
    }

    buyBtnClick() {
        Audio_Script.instance.play("pop")

        if (this.itemType === "Car") {
            this.node.parent.getComponent(Car_Level_Screen_Scriprt).unlockCar()
        } else {
            this.node.parent.getComponent(Scenery_Level_Screen_Script).unlockCar()
        }
    }

    watchAdBtn() {
        Audio_Script.instance.play("pop")

        GoogleAdMob.getInstance().ShowRewardedVideoAd("afterWatchAD")
    }

    afterWatchAD() {
        this.closeBtn()

        let gameData = localStorage.getItem("gameData")
        let obj = JSON.parse(gameData)

        Global_Script.starCount = Number(obj.StarCount);
        Global_Script.starCount += 10;

        this.node.parent.getChildByPath("Top_Panel/Star_Collect/Star_Count").getComponent(Label).string = Global_Script.starCount.toString();
        obj.StarCount = Global_Script.starCount;

        Audio_Script.instance.play("Effect_S3")
        this.node.parent.getChildByPath("Top_Panel/Star_Collect/starBurstParticle").getComponent(ParticleSystem2D).resetSystem()

        localStorage.setItem("gameData", JSON.stringify(obj))
    }
}
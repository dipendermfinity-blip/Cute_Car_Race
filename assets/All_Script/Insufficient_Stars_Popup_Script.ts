import { _decorator, Component, Node, Tween, tween, UIOpacity, Vec3 } from 'cc';
import { Audio_Script } from './Audio_Script';
const { ccclass, property } = _decorator;

@ccclass('Insufficient_Stars_Popup_Script')
export class Insufficient_Stars_Popup_Script extends Component {

    onEnable() {
        this.node.getChildByName("Popup").children.forEach((child, index) => {
            Tween.stopAllByTarget(child)
            child.setScale(0, 0, 0)
        })

        tween(this.node.getChildByName("Black_Screen").getComponent(UIOpacity))
            .to(0.2, { opacity: 255 })
            .call(() => {
                tween(this.node.getChildByName("Popup"))
                    .to(0.3, { scale: new Vec3(1, 1, 1) }, { easing: "backOut" })
                    .call(() => {
                        this.node.getChildByName("Popup").children.forEach((child, index) => {
                            tween(child)
                                .delay(index * 0.1)
                                .to(0.3, { scale: new Vec3(1, 1, 1) }, { easing: "backOut" })
                                .start()
                        })
                    })
                    .start()
            })
            .start()
    }

    closeBtnClick() {
        Audio_Script.instance.play("pop")

        tween(this.node.getChildByName("Black_Screen").getComponent(UIOpacity))
            .to(0.2, { opacity: 0 })
            .start()

        tween(this.node.getChildByName("Popup"))
            .to(0.2, { scale: new Vec3(0, 0, 0) }, { easing: "backIn" })
            .call(() => {
                this.node.getChildByName("Popup").children.forEach(child => {
                    Tween.stopAllByTarget(child)
                    child.setScale(0, 0, 0)
                })

                this.node.getChildByName("Popup").setScale(0, 0, 0)
                this.node.active = false;
            })
            .start()
    }

    moreOfferBtnClick() {
        Audio_Script.instance.play("pop")
        
        this.node.active = false;
        this.node.parent.getChildByName("Shop").active = true;
    }

    purchaseBtn() {
        Audio_Script.instance.play("pop")
        
        this.node.parent.getChildByName("Shop").active = true;
    }
}


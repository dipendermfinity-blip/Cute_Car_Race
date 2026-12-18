import { _decorator, Component, director, game, Input, input, instantiate, KeyCode, Label, Node, Prefab, sys, Tween, Widget } from 'cc';
import { Global_Script } from './Global_Script';
import { Audio_Script } from './Audio_Script';
import { GoogleAdMob } from './GoogleAdMob';
import { Billing } from './Billing';
import { Remove_Ads_Popup_Script } from './Remove_Ads_Popup_Script';
const { ccclass, property } = _decorator;

@ccclass('Top_Panel_Script')
export class Top_Panel_Script extends Component {

    /** Opened by the Remove Ads button (home, car and theme screens). */
    @property(Prefab) removeAdsPopup: Prefab = null;

    protected onLoad(): void {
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
        let gameData = localStorage.getItem("gameData")
        let obj = JSON.parse(gameData)
        let starCount = obj.StarCount;

        this.node.getChildByPath("Star_Collect/Star_Count").getComponent(Label).string = starCount;

        if (Global_Script.Current_Level === "Home_Screen") {
            this.node.getChildByName("Home").active = false;

            this.node.getChildByName("Share").active = true;
        } else if (Global_Script.Current_Level === "Car_Level_Screen" || Global_Script.Current_Level === "Scenery_Level_Screen") {
            this.node.getChildByName("Shop_Now").active = true;
            this.node.getChildByName("Select_Label").active = true;

            if (Global_Script.Current_Level === "Scenery_Level_Screen") {
                this.node.getChildByName("Select_Label").getComponent(Label).string = "Select Theme"
                this.node.getChildByName("Car_Btn").active = true;
                this.node.getChildByName("Home").active = false;
            } else {
                this.node.getChildByName("Home").active = true;
                this.node.getChildByName("Car_Btn").active = false;
                this.node.getChildByName("Select_Label").getComponent(Label).string = "Select Car"
            }
        } else {
            this.node.getChildByName("Home").active = false;
            this.node.getChildByName("Setting").active = false;
            this.node.getChildByName("Star_Collect").active = false;

            this.node.getChildByName("Pause").active = true;
            this.node.getChildByName("Horn").active = true;
        }

        input.on(Input.EventType.KEY_UP, this.onKeyReleased, this);

        this.setupRemoveAds();
    }

    onDestroy() {
        game.off(Remove_Ads_Popup_Script.EVENT_REMOVED, this.onAdsRemoved, this);
    }

    /** The Remove Ads button: on the home, car and theme screens, until the ads are removed. */
    private setupRemoveAds() {
        const button = this.node.getChildByName("Remove_Ads");
        if (!button) return;
        const menu = ["Home_Screen", "Car_Level_Screen", "Scenery_Level_Screen"].indexOf(Global_Script.Current_Level) >= 0;
        button.active = menu && !Remove_Ads_Popup_Script.isRemoved();
        if (!button.active) return;
        game.on(Remove_Ads_Popup_Script.EVENT_REMOVED, this.onAdsRemoved, this);
        this.checkStore(0);
    }

    /** Bought before (e.g. before a reinstall): the store knows, once it has loaded. */
    private checkStore(attempt: number) {
        if (!Billing.available) return;
        if (!Billing.isReady()) {
            if (attempt < 20) this.scheduleOnce(() => this.checkStore(attempt + 1), 0.5);
            return;
        }
        if (Billing.isPurchased(Remove_Ads_Popup_Script.PRODUCT_ID)) Remove_Ads_Popup_Script.grant();
    }

    private onAdsRemoved() {
        const button = this.node.getChildByName("Remove_Ads");
        if (button) button.active = false;
    }

    removeAdsBtnClick() {
        Audio_Script.instance.play("pop")
        let popup = this.node.parent.getChildByName("Remove_Ads_Popup");
        if (!popup && this.removeAdsPopup) {
            popup = instantiate(this.removeAdsPopup);
            popup.active = false;
            this.node.parent.addChild(popup);
        }
        if (!popup) return;
        // Over everything else on the screen
        popup.setSiblingIndex(this.node.parent.children.length - 1);
        popup.active = true;
    }

    onKeyReleased(event) {
        if (sys.os == sys.OS.ANDROID) {
            switch (event.keyCode) {
                case KeyCode.BACKSPACE:
                    Tween.stopAll();
                    this.unscheduleAllCallbacks();
                    Audio_Script.instance.StopAll();

                    if (Global_Script.Current_Level == "Home_Screen") {
                        GoogleAdMob.getInstance().exitGame();
                    }
                    else if (Global_Script.Current_Level == "Car_Level_Screen") {
                        director.loadScene("Home_Screen");
                        Global_Script.Current_Level = "Home_Screen";
                    }
                    else if (Global_Script.Current_Level == "Scenery_Level_Screen") {
                        director.loadScene("Car_Level_Screen");
                        Global_Script.Current_Level = "Car_Level_Screen";
                    }
                    else {
                        director.loadScene("Loading_Scene");
                        Global_Script.Current_Level = "Scenery_Level_Screen";
                    }
                    break;
            }
        }
    }

    shopBtnClick() {
        Audio_Script.instance.play("pop")
        this.node.parent.getChildByName("Shop").active = true;
    }

    shopCloseBtn() {
        Audio_Script.instance.play("pop")
        this.node.parent.getChildByName("Shop").active = false;
    }

    settingBtnClick() {
        Audio_Script.instance.play("pop")
        this.node.parent.getChildByName("Setting_Popup").active = true;
    }

    pauseBtnClick() {
        this.settingBtnClick()
    }

    moreAppsBtnClick() {
        Audio_Script.instance.play("pop")
        GoogleAdMob.getInstance().Moreapps()
    }

    homeBtnClick() {
        if (sys.os == sys.OS.ANDROID) {
            GoogleAdMob.getInstance().OpenKeyBackDialog();
        } else {
            Audio_Script.instance.play("pop")
            director.loadScene("Home_Screen")
            Global_Script.Current_Level = "Home_Screen"
        }
    }

    carBtnClick() {
        Audio_Script.instance.play("pop")
        director.loadScene("Car_Level_Screen")
        Global_Script.Current_Level = "Car_Level_Screen"
    }

    hornClick() {
        Audio_Script.instance.play("Horn")
    }

    shareBtnClick() {
        Audio_Script.instance.play("pop")
        GoogleAdMob.getInstance().Moreapps()
    }
}
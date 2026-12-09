import { _decorator, Component, director, Input, input, KeyCode, Label, Node, sys, Tween, Widget } from 'cc';
import { Global_Script } from './Global_Script';
import { Audio_Script } from './Audio_Script';
import { GoogleAdMob } from './GoogleAdMob';
const { ccclass, property } = _decorator;

@ccclass('Top_Panel_Script')
export class Top_Panel_Script extends Component {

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
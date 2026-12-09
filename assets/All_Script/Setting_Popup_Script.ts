import { _decorator, Component, director, input, Input, KeyCode, Node, Slider, Sprite, sys, Tween, tween, UIOpacity, Vec3 } from 'cc';
import { Global_Script } from './Global_Script';
import { Audio_Script } from './Audio_Script';
import { GoogleAdMob } from './GoogleAdMob';
const { ccclass, property } = _decorator;

@ccclass('Setting_Popup_Script')
export class Setting_Popup_Script extends Component {

    settingPopup: Node = null;
    /** Where the popup's slide in / out is. Its buttons only work once it is fully "open": a tap during the slide
     *  (e.g. rapid taps on Pause landing on Resume as it slides past) used to start closing it, and then the end of
     *  the slide-in paused the game, freezing the popup halfway out. */
    private state: "opening" | "open" | "closing" = "opening";

    /** True if a button press may act now (popup fully open); also blocks repeated presses while it closes. */
    private takeButtonPress(): boolean {
        if (this.state !== "open") return false;
        this.state = "closing";
        return true;
    }

    onEnable() {
        this.state = "opening";
        this.settingPopup = this.node.getChildByName("Popup")
        Tween.stopAllByTarget(this.settingPopup)
        Tween.stopAllByTarget(this.settingPopup.getChildByPath("Popup_Spine/Tyre_1"))
        Tween.stopAllByTarget(this.settingPopup.getChildByPath("Popup_Spine/Tyre_2"))
        this.settingPopup.setPosition(new Vec3(-1400, 0, 0));

        this.settingPopup.getChildByPath("Popup_Spine/Tyre_1").setRotationFromEuler(0, 0, 180);
        this.settingPopup.getChildByPath("Popup_Spine/Tyre_2").setRotationFromEuler(0, 0, 180);

        if (Global_Script.Current_Level === "Home_Screen" || Global_Script.Current_Level === "Car_Level_Screen" || Global_Script.Current_Level === "Scenery_Level_Screen") {
            this.settingPopup.getChildByPath("Popup_Spine/Ribbon/Setting").active = true;
            this.settingPopup.getChildByPath("Popup_Spine/Ribbon/Pause").active = false;

            this.settingPopup.getChildByPath("Popup_Spine/Resume").active = false;
            this.settingPopup.getChildByPath("Popup_Spine/Levels").active = false;

            this.settingPopup.getChildByPath("Popup_Spine/Rate_Us").active = true;
            this.settingPopup.getChildByPath("Popup_Spine/More_Apps").active = true;
        } else {
            this.settingPopup.getChildByPath("Popup_Spine/Close").active = false;
            this.settingPopup.getChildByPath("Popup_Spine/Ribbon/Pause").active = true;
            this.settingPopup.getChildByPath("Popup_Spine/Ribbon/Setting").active = false;

            this.settingPopup.getChildByPath("Popup_Spine/Resume").active = true;
            this.settingPopup.getChildByPath("Popup_Spine/Levels").active = true;

            this.settingPopup.getChildByPath("Popup_Spine/More_Apps").active = false;
            this.settingPopup.getChildByPath("Popup_Spine/Rate_Us").active = false;
        }

        this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Sound_Node/Sound_Slider/Slider").getComponent(Slider).progress = Global_Script.Sound;
        this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Sound_Node/Sound_Slider/Slider/Progress_Fill").getComponent(Sprite).fillRange = Global_Script.Sound;

        if (Global_Script.Sound === 0) {
            this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Sound_Node/Sound_Icon/Off").active = true;
        } else {
            this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Sound_Node/Sound_Icon/Off").active = false;
        }

        this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Music_Node/Music_Slider/Slider").getComponent(Slider).progress = Global_Script.Music;
        this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Music_Node/Music_Slider/Slider/Progress_Fill").getComponent(Sprite).fillRange = Global_Script.Music;

        if (Global_Script.Music === 0) {
            this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Music_Node/Music_Icon/Off").active = true;
        } else {
            this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Music_Node/Music_Icon/Off").active = false;
        }

        input.on(Input.EventType.KEY_UP, this.onKeyReleased, this);

        Audio_Script.instance.play("Tool_In_Sound")

        tween(this.node.getChildByName("Black_Screen").getComponent(UIOpacity))
            .to(0.5, { opacity: 255 })
            .start()

        tween(this.settingPopup)
            .to(0.5, { position: new Vec3(0, 0, 0) }, { easing: "backOut" })
            .start()

        tween(this.settingPopup.getChildByPath("Popup_Spine/Tyre_1"))
            .to(0.5, { eulerAngles: new Vec3(0, 0, -360) }, { easing: "backOut" })
            .start()

        tween(this.settingPopup.getChildByPath("Popup_Spine/Tyre_2"))
            .to(0.5, { eulerAngles: new Vec3(0, 0, -360) }, { easing: "backOut" })
            .call(() => {
                if (this.state !== "opening") return;
                this.state = "open";

                if (Global_Script.Current_Level === "Home_Screen" || Global_Script.Current_Level === "Car_Level_Screen" || Global_Script.Current_Level === "Scenery_Level_Screen") {

                } else {
                    director.pause()
                }
            })
            .start()
    }

    SoundSliderManage() {
        let Progress = this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Sound_Node/Sound_Slider/Slider").getComponent(Slider).progress;
        this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Sound_Node/Sound_Slider/Slider/Progress_Fill").getComponent(Sprite).fillRange = Progress;

        if (Progress === 0) {
            this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Sound_Node/Sound_Icon/Off").active = true;
            Audio_Script.instance.mute()
        } else {
            this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Sound_Node/Sound_Icon/Off").active = false;
            Audio_Script.instance.unMute()
        }

        Global_Script.Sound = Progress;
        // Audio_Script.instance.unMute();
    }

    MusicSliderManage() {
        let musicSlider = this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Music_Node/Music_Slider/Slider").getComponent(Slider);
        let Progress = musicSlider.progress;
        // Snap a near-empty bar to exactly 0 so the far left always means music off
        if (Progress < 0.01) {
            Progress = 0;
            musicSlider.progress = 0;
        }
        this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Music_Node/Music_Slider/Slider/Progress_Fill").getComponent(Sprite).fillRange = Progress;

        // Set before unMuteBg so the music uses the new volume
        Global_Script.Music = Progress;

        if (Progress === 0) {
            this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Music_Node/Music_Icon/Off").active = true;
            Audio_Script.instance.muteBg()
        } else {
            this.node.getChildByPath("Popup/Popup_Spine/Popup_Back/Music_Node/Music_Icon/Off").active = false;
            Audio_Script.instance.unMuteBg()
        }
    }

    onKeyReleased(event) {
        if (sys.os == sys.OS.ANDROID) {
            switch (event.keyCode) {
                case KeyCode.BACKSPACE:
                    Tween.stopAll();
                    this.unscheduleAllCallbacks();
                    Audio_Script.instance.StopAll();

                    let inMenu = Global_Script.Current_Level === "Home_Screen" || Global_Script.Current_Level === "Car_Level_Screen" || Global_Script.Current_Level === "Scenery_Level_Screen";

                    director.loadScene("Loading_Scene");
                    // From a play area go back to the theme screen; menu screens keep going to the car screen
                    Global_Script.Current_Level = inMenu ? "Car_Level_Screen" : "Scenery_Level_Screen";
                    break;
            }
        }
    }

    closeBtn(event) {
        if (!this.takeButtonPress()) return;

        if (Global_Script.Current_Level === "Home_Screen" || Global_Script.Current_Level === "Car_Level_Screen" || Global_Script.Current_Level === "Scenery_Level_Screen") {

        } else {
            director.resume()
        }

        this.scheduleOnce(() => {
            Audio_Script.instance.play("pop")

            tween(event.target)
                .by(0.1, { scale: new Vec3(-0.1, -0.1, -0.1) })
                .by(0.1, { scale: new Vec3(0.1, 0.1, 0.1) })
                .call(() => {
                    Audio_Script.instance.play("Tool_Out_Sound")

                    tween(this.node.getChildByName("Black_Screen").getComponent(UIOpacity))
                        .to(0.5, { opacity: 0 })
                        .start()

                    tween(this.settingPopup)
                        .to(0.5, { position: new Vec3(1400, 0, 0) }, { easing: "backIn" })
                        .start()

                    tween(this.settingPopup.getChildByPath("Popup_Spine/Tyre_1"))
                        .to(0.5, { eulerAngles: new Vec3(0, 0, 180) }, { easing: "backIn" })
                        .start()

                    tween(this.settingPopup.getChildByPath("Popup_Spine/Tyre_2"))
                        .to(0.5, { eulerAngles: new Vec3(0, 0, 180) }, { easing: "backIn" })
                        .call(() => {
                            this.settingPopup.getChildByPath("Popup_Spine/Close").setScale(0.7, 0.7, 0.7)
                            this.settingPopup.getChildByPath("Popup_Spine/Resume").setScale(1.1, 1.1, 1.1)
                            this.node.active = false;
                        })
                        .start()
                })
                .start()

        })
    }

    rateUsBtn() {
        Audio_Script.instance.play("pop")
        GoogleAdMob.getInstance().RateUs()
    }

    moreAppsBtn() {
        Audio_Script.instance.play("pop")
        GoogleAdMob.getInstance().Moreapps()
    }

    replayBtnClick(event) {
        if (!this.takeButtonPress()) return;
        Audio_Script.instance.play("pop")

        if (Global_Script.Current_Level === "Home_Screen" || Global_Script.Current_Level === "Car_Level_Screen" || Global_Script.Current_Level === "Scenery_Level_Screen") {

        } else {
            director.resume()
        }

        Global_Script.isGameFinished = false;
        Global_Script.endFlatStartX = 0;

        director.loadScene("Loading_Scene")
    }

    levelBtnClick(event) {
        if (!this.takeButtonPress()) return;

        if (Global_Script.Current_Level === "Home_Screen" || Global_Script.Current_Level === "Car_Level_Screen" || Global_Script.Current_Level === "Scenery_Level_Screen") {

        } else {
            director.resume()
        }

        this.scheduleOnce(() => {
            Audio_Script.instance.play("pop")

            if (sys.os === sys.OS.ANDROID) {
                // The popup stays up behind the native "leave?" dialog, so its buttons must keep working if it's cancelled
                this.state = "open";
                GoogleAdMob.getInstance().OpenKeyBackDialog();
            } else {
                Global_Script.isGameFinished = false;
                Global_Script.endFlatStartX = 0;

                director.loadScene("Loading_Scene")
                Global_Script.Current_Level = "Scenery_Level_Screen";
            }
        }, 0)
    }
}


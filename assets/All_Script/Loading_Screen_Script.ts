import { _decorator, Component, Node, Label, director, game, ResolutionPolicy, sys, view } from 'cc';
import { Global_Script } from './Global_Script';
import { GoogleAdMob } from './GoogleAdMob';
import { Audio_Script } from './Audio_Script';
const { ccclass } = _decorator;

@ccclass('Loading_Screen_Script')
export class Loading_Screen_Script extends Component {

    private label: Label = null;
    private dotCount = 0;

    onLoad() {
        if (Global_Script.Current_Level === "Start") {
            this.AdjustCanvasSize();
            Audio_Script.instance.onLoad()
        }
    }

    start() {
        let loadingNode = this.node.getChildByName("Loading_Label");
        this.label = loadingNode.getComponent(Label);

        // Full screen ad comes after every loading except first launch, and never once Remove Ads is purchased
        let savedData = localStorage.getItem("gameData");
        let removeAds = savedData ? JSON.parse(savedData).RemoveAdState === true : false;
        // Changed by Claude: no full screen ad after tapping Play on the Home screen.
        // Global_Script.playScrollEntry is set to true only by the Play button (Home_Screen_Script.playBtnClick)
        // and is cleared as soon as the Select Car screen opens, so here it is true only on the Play path.
        // All other loadings still show the full screen ad as before.
        // Old line (full ad on every loading, Play included):
        // let willShowAd = Global_Script.Current_Level !== "Start" && GoogleAdMob.getInstance().FullScreenAdAvailable() && !removeAds;
        let willShowAd = Global_Script.Current_Level !== "Start" && !Global_Script.playScrollEntry && GoogleAdMob.getInstance().FullScreenAdAvailable() && !removeAds;
        this.node.getChildByName("Ad_Label").active = willShowAd;

        this.schedule(this.updateDots, 0.5);

        this.scheduleOnce(() => {
            this.unschedule(this.updateDots)

            if (Global_Script.Current_Level === "Start") {
                director.loadScene("Home_Screen")
                Global_Script.Current_Level = "Home_Screen";
                Audio_Script.instance.playBackgroundMusic("BG_S")
            } else {
                let sceneName = Global_Script.Current_Level;
                if (willShowAd) {
                    GoogleAdMob.getInstance().ShowFullScreenAd()
                }
                director.loadScene(sceneName)
            }
        }, 3)

        if (Global_Script.Current_Level === "Start") {
            let gameData = localStorage.getItem("gameData");

            if (!gameData) {
                let gameDataObject = {
                    "StarCount": 0,
                    "UnlockedCars": [],
                    "UnlockedThemes": [],
                    "SublevelIndexes": {
                        "Nature": 1,
                        "Snow": 1,
                        "Beach": 1,
                        "Jungle": 1,
                        "Night": 1,
                        "Space": 1,
                        "Dunes": 1,
                        "Undersea": 1,
                        "Volcano": 1,
                        "Cave": 1
                    },
                    "RemoveAdState": false,
                    // A new player: the first level starts with how to play (see Tutorial)
                    "TutorialDone": false
                }

                localStorage.setItem("gameData", JSON.stringify(gameDataObject))
                Global_Script.starCount = Number(gameDataObject.StarCount);
            } else {
                let gameData = localStorage.getItem("gameData")
                let obj = JSON.parse(gameData)
                Global_Script.starCount = Number(obj.StarCount);
                console.log("Star Count : " + Global_Script.starCount);
            }
        }
    }

    updateDots() {
        this.dotCount++;
        if (this.dotCount > 3) this.dotCount = 0;

        let dots = ".".repeat(this.dotCount);
        this.label.string = "Loading" + dots;
    }

    AdjustCanvasSize() {
        if (sys.os == sys.OS.ANDROID || sys.os == sys.OS.IOS) {
            const standardRadio = 16 / 9;
            const currentRadio = view.getVisibleSize().width / view.getVisibleSize().height;

            console.log("Standard Ratio : " + standardRadio);
            console.log("Current Ration : " + currentRadio);

            if (currentRadio <= standardRadio) {
                view.setDesignResolutionSize(view.getDesignResolutionSize().width, view.getDesignResolutionSize().height, ResolutionPolicy.FIXED_WIDTH);
            }
            else {
                view.setDesignResolutionSize(view.getDesignResolutionSize().width, view.getDesignResolutionSize().height, ResolutionPolicy.FIXED_HEIGHT);
            }
        }
    }
}
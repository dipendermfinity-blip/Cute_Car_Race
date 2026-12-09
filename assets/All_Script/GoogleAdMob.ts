import { _decorator, Component, game, native, sys } from 'cc';
import { TEST_MODE } from './TestMode';
const { ccclass, property } = _decorator;

@ccclass('GoogleAdMob')
export class GoogleAdMob extends Component {

    public static instance: GoogleAdMob;
    public static getInstance(): GoogleAdMob {
        if (!GoogleAdMob.instance) {
            GoogleAdMob.instance = new GoogleAdMob();
        }
        return GoogleAdMob.instance;
    }

    RateUs() {
        native.reflection.callStaticMethod("com/cocos/lib/CocosActivity", "rateGame", "()V");
    }

    Moreapps() {
        native.reflection.callStaticMethod("com/cocos/lib/CocosActivity", "showMoreApps", "()V");
    }

    ShowRewardedVideoAd(Id: string) {
        if (sys.os === sys.OS.ANDROID) {
            native.reflection.callStaticMethod("com/cocos/lib/CocosActivity", "showRewardedVideo", "(Ljava/lang/String;)V", Id);
        } else if (TEST_MODE) {
            // OK = watched to the end (reward is given), Cancel = closed early (no reward)
            let watched = window.confirm("[Test rewarded ad]\n\nOK = watched to the end, Cancel = closed early");
            console.log(`[TestMode] Rewarded ad ${watched ? "watched, sending " + Id : "closed early, no reward"}`);
            if (watched) {
                setTimeout(() => game.emit(Id), 0);
            }
        }
        // else if (sys.os === sys.OS.IOS) {
        //     try {
        //         if (typeof globalThis['jsbShowRewardedVideoAd'] === 'function') {
        //             globalThis['jsbShowRewardedVideoAd'](Id);
        //         }

        //     } catch (e) {
        //         console.error("Native call failed", e);
        //     }
        // } else {
        //     game.emit(Id)
        // }
    }

    OpenKeyBackDialog() {
        native.reflection.callStaticMethod("com/cocos/lib/CocosActivity", "openKeyBackDialog", "()V");
    }

    exitGame() {
        native.reflection.callStaticMethod("com/cocos/lib/CocosActivity", "exitGame", "()V");
    }

    /** Whether full screen ads can play on this platform (Android, or test mode in the editor preview). */
    FullScreenAdAvailable(): boolean {
        return sys.os === sys.OS.ANDROID || TEST_MODE;
    }

    ShowFullScreenAd() {
        if (sys.os === sys.OS.ANDROID) {
            native.reflection.callStaticMethod("com/cocos/game/AppActivity", "tryShowAd", "()V");
        } else if (TEST_MODE) {
            console.log("[TestMode] Full screen ad would show now");
        }
    }

    ShowNativeAd() {
        if (sys.os === sys.OS.ANDROID) {
            native.reflection.callStaticMethod("com/cocos/game/AppActivity", "tryShowAd", "()V");
        }
    }

    HideBannerAd() {
        if (sys.os === sys.OS.IOS) {
            try {
                if (typeof globalThis['jsbHideBannerAd'] === 'function') {
                    globalThis['jsbHideBannerAd']();
                }
            } catch (e) {
                console.error("Native call failed", e);
            }
        }
    }

    ShowBannerAd() {
        if (sys.os === sys.OS.IOS) {
            try {
                if (typeof globalThis['jsbShowBannerAd'] === 'function') {
                    globalThis['jsbShowBannerAd']();
                }
            } catch (e) {
                console.error("Native call failed", e);
            }
        }
    }

    InAppPurchase(Id: string) {
        if (sys.os === sys.OS.ANDROID) {
            native.reflection.callStaticMethod("com/cocos/game/AppActivity", "buyProduct", "(Ljava/lang/String;)V", Id);
        }
    }

    GetInAppPrice() {
        if (sys.os === sys.OS.ANDROID) {
            native.reflection.callStaticMethod("com/cocos/game/AppActivity", "getInAppPrice", "()V");
        }
    }

    ShowBoxAd() {
        if (sys.os === sys.OS.ANDROID) {
            native.reflection.callStaticMethod("com/cocos/lib/CocosActivity", "showNativeFullAd", "()V");
        }
    }

    LevelStartLog(levelName: string) {
        if (sys.os === sys.OS.ANDROID) {
            native.reflection.callStaticMethod("com/cocos/lib/CocosActivity", "logLevelStart", "(Ljava/lang/String;)V", levelName);
        } else if (TEST_MODE) {
            console.log(`[TestMode] Level start log: ${levelName}`);
        }
    }

    LevelCompleteLog() {
        if (sys.os === sys.OS.ANDROID) {
            native.reflection.callStaticMethod("com/cocos/lib/CocosActivity", "logLevelComplete", "()V");
        } else if (TEST_MODE) {
            console.log("[TestMode] Level complete log");
        }
    }

    Vibrate() {
        if (sys.os === sys.OS.ANDROID) {
            native.reflection.callStaticMethod("com/cocos/lib/CocosHelper", "vibrate", "(F)V", 0.1);
        }
    }

    LevelExitLog() {
        if (sys.os === sys.OS.ANDROID) {
            native.reflection.callStaticMethod("com/cocos/lib/CocosActivity", "logLevelExit", "()V");
        } else if (TEST_MODE) {
            console.log(`[TestMode] Level exit log`);
        }
    }
}
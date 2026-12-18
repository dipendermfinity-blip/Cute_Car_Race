import { _decorator, Component, game, Label, Node, ParticleSystem2D, Tween, tween, UITransform, Vec3 } from 'cc';
import { Global_Script } from './Global_Script';
import { GoogleAdMob } from './GoogleAdMob';
import { Audio_Script } from './Audio_Script';
import { Billing } from './Billing';
import { Remove_Ads_Popup_Script } from './Remove_Ads_Popup_Script';

const { ccclass, property } = _decorator;

@ccclass('Shop_Screen_Script')
export class Shop_Screen_Script extends Component {

    selectedNode: Node = null;
    starParticle: Node = null;

    onEnable() {
        game.on("afterWatchADShop", this.afterWatchADShop, this);

        Billing.init();

        this.starParticle = this.node.getChildByName("starParticle");

        let obj: any = {
            StarCount: 0,
            RemoveAdState: false
        };

        try {
            const gameData = localStorage.getItem("gameData");

            if (gameData) {
                const parsedData = JSON.parse(gameData);

                if (parsedData && typeof parsedData === "object") {
                    obj = {
                        StarCount: parsedData.StarCount ?? 0,
                        RemoveAdState: parsedData.RemoveAdState ?? false
                    };
                }
            }
        } catch (error) {
            console.error("Failed to parse gameData:", error);
        }

        const starCountLabel = this.node.getChildByPath("Star_Collect/Star_Count")?.getComponent(Label);

        if (starCountLabel) {
            starCountLabel.string = String(obj.StarCount);
        }

        this.syncRemoveAdState(obj);
    }

    syncRemoveAdState(obj: any): void {
        const REMOVE_ADS_ID = "com.funworld.cutecarracinggame.removeads";

        const applyRemoved = () => {
            const removeAds = this.node.getChildByName("Remove_Ads");
            const pack2 = this.node.getChildByName("Star_Pack_2");
            const pack4 = this.node.getChildByName("Star_Pack_4");

            if (removeAds) removeAds.active = false;
            pack2?.setPosition(-106.433, -144.855, 0);
            pack4?.setPosition(104.867, -144.855, 0);
        };

        if (obj.RemoveAdState === true) {
            applyRemoved();
            this.refreshPrices();
            return;
        }

        if (!Billing.available) {
            this.refreshPrices();
            return;
        }

        this.waitForBillingReady(() => {
            if (Billing.isPurchased(REMOVE_ADS_ID)) {
                obj.RemoveAdState = true;

                let gameData = localStorage.getItem("gameData");
                let stored = gameData ? JSON.parse(gameData) : {};
                stored.RemoveAdState = true;
                localStorage.setItem("gameData", JSON.stringify(stored));
                game.emit(Remove_Ads_Popup_Script.EVENT_REMOVED);

                applyRemoved();
            }
            this.refreshPrices();
        });
    }

    waitForBillingReady(cb: () => void, attempts: number = 0): void {
        const MAX_ATTEMPTS = 20;
        if (Billing.isReady()) {
            cb();
            return;
        }
        if (attempts >= MAX_ATTEMPTS) {
            console.warn("[Shop] Billing not ready after waiting — giving up sync check.");
            return;
        }
        this.scheduleOnce(() => this.waitForBillingReady(cb, attempts + 1), 0.5);
    }

    onDisable() {
        game.off("afterWatchADShop", this.afterWatchADShop, this);
    }

    refreshPrices(): void {
        const priceMap: Array<{ id: string; path: string }> = [
            { id: "com.funworld.cutecarracinggame.70stars", path: "Star_Pack_1/Purchase_Btn/Price" },
            { id: "com.funworld.cutecarracinggame.140stars", path: "Star_Pack_2/Purchase_Btn/Price" },
            { id: "com.funworld.cutecarracinggame.250stars", path: "Star_Pack_3/Purchase_Btn/Price" },
            { id: "com.funworld.cutecarracinggame.750stars", path: "Star_Pack_4/Purchase_Btn/Price" },
            { id: "com.funworld.cutecarracinggame.removeads", path: "Remove_Ads/Purchase_Btn/Price" },
        ];

        for (const { id, path } of priceMap) {
            const label = this.node.getChildByPath(path)?.getComponent(Label);
            if (!label) continue;

            if (Billing.available && Billing.isReady()) {
                const product = Billing.getProduct(id);
                label.string = product ? product.price : "--";
            } else {
                const cached = localStorage.getItem(id);
                label.string = cached ?? "--";
            }
        }
    }

    watchAdBtn(event) {
        Audio_Script.instance.play("pop");
        this.selectedNode = event.target;
        GoogleAdMob.getInstance().ShowRewardedVideoAd("afterWatchADShop");
    }

    afterWatchADShop() {
        this.updateCoin(10);
    }

    inAppPurchaseBtn(event, Id) {
        Audio_Script.instance.play("pop");
        this.selectedNode = event.target;

        if (!Billing.available) {
            console.warn("[Shop] Billing unavailable. Must run on Android.");
            return;
        }

        Billing.purchase(Id)
            .then((res) => {
                this.onPurchaseSuccess(res.productId);
            })
            .catch((res) => {
                console.error(`[Shop] Purchase FAILED: ${Id}, code: ${res?.code}`);
            });
    }

    onPurchaseSuccess(id: string): void {
        if (id === "com.funworld.cutecarracinggame.removeads") {
            this.removeAdSuccess();
        } else if (id === "com.funworld.cutecarracinggame.70stars") {
            this.updateCoin(70);
        } else if (id === "com.funworld.cutecarracinggame.140stars") {
            this.updateCoin(140);
        } else if (id === "com.funworld.cutecarracinggame.250stars") {
            this.updateCoin(250);
        } else if (id === "com.funworld.cutecarracinggame.750stars") {
            this.updateCoin(750);
        }
    }

    updateCoin(starCount) {
        let gameData = localStorage.getItem("gameData");
        let obj = JSON.parse(gameData);

        Global_Script.starCount = Number(obj.StarCount);
        Global_Script.starCount += starCount;
        obj.StarCount = Global_Script.starCount.toString();

        localStorage.setItem("gameData", JSON.stringify(obj));

        this.playStarParticle(this.selectedNode);
    }

    playStarParticle(startNode: Node) {
        let particleComp = this.starParticle.getComponent(ParticleSystem2D);

        let localStartPos = startNode.getWorldPosition();
        let startPos = this.node.getComponent(UITransform).convertToNodeSpaceAR(new Vec3(localStartPos.x, localStartPos.y, 0));
        let endPos = this.node.getChildByName("Star_Collect").getPosition();

        let distance = Vec3.distance(startPos, endPos);
        let time = distance / 1000;

        Tween.stopAllByTarget(this.starParticle);

        this.starParticle.setPosition(startPos);
        this.starParticle.active = true;
        particleComp.resetSystem();

        Audio_Script.instance.play("Effect_S3");

        tween(this.starParticle)
            .to(time, { position: endPos })
            .delay(0.2)
            .call(() => {
                this.node.getChildByPath("Star_Collect/Star_Count").getComponent(Label).string = Global_Script.starCount.toString();
                this.node.parent.getChildByPath("Top_Panel/Star_Collect/Star_Count").getComponent(Label).string = Global_Script.starCount.toString();
                this.starParticle.active = false;
            })
            .start();
    }

    removeAdSuccess() {
        console.log("Remove Ad Success");

        let gameData = localStorage.getItem("gameData");
        let obj = JSON.parse(gameData);

        obj.RemoveAdState = true;

        this.node.getChildByName("Remove_Ads").active = false;
        this.node.getChildByName("Star_Pack_2").setPosition(-106.433, -144.855, 0);
        this.node.getChildByName("Star_Pack_4").setPosition(104.867, -144.855, 0);

        localStorage.setItem("gameData", JSON.stringify(obj));
        // (The separate Remove Ads button hides too)
        game.emit(Remove_Ads_Popup_Script.EVENT_REMOVED);
    }
}
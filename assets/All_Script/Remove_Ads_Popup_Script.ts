import { _decorator, Component, game, Label, Node, Tween, tween, UIOpacity, Vec3 } from 'cc';
import { Audio_Script } from './Audio_Script';
import { Billing } from './Billing';
import { GoogleAdMob } from './GoogleAdMob';
const { ccclass } = _decorator;

/**
 * The Remove Ads popup, opened by the Remove Ads button on the home, car and theme screens (see Top_Panel_Script).
 * It sells the same thing as the Remove Ads card in the shop.
 */
@ccclass('Remove_Ads_Popup_Script')
export class Remove_Ads_Popup_Script extends Component {

    static readonly PRODUCT_ID = "com.funworld.cutecarracinggame.removeads";
    /** Sent on `game` once the ads are removed, so whatever offers it (the button, the shop card) can hide. */
    static readonly EVENT_REMOVED = "removeAdsPurchased";

    /** Whether the player has removed the ads (saved in gameData). */
    static isRemoved(): boolean {
        try {
            const raw = localStorage.getItem("gameData");
            return raw ? JSON.parse(raw)?.RemoveAdState === true : false;
        } catch (e) {
            return false;
        }
    }

    /** Saves that the ads are removed, hides the banner and tells everything that offers it. */
    static grant() {
        let obj: any = {};
        try {
            obj = JSON.parse(localStorage.getItem("gameData") || "{}") || {};
        } catch (e) {
            obj = {};
        }
        obj.RemoveAdState = true;
        localStorage.setItem("gameData", JSON.stringify(obj));
        GoogleAdMob.getInstance().HideBannerAd();
        game.emit(Remove_Ads_Popup_Script.EVENT_REMOVED);
    }

    /** A purchase is on its way (the store's own screen is open). */
    private busy = false;
    /** The offer's title and main line as set in the prefab (the thank-you replaces them for a moment). */
    private offerTitle = "";
    private offerInfo = "";

    /** Each item's size as set in the prefab (the pop-in grows them back to it). */
    private sizes = new Map<Node, Vec3>();

    onLoad() {
        this.offerTitle = this.getText("Popup/Title");
        this.offerInfo = this.getText("Popup/Info");
        this.node.getChildByName("Popup").children.forEach(child => this.sizes.set(child, child.scale.clone()));
    }

    private sizeOf(child: Node): Vec3 {
        return (this.sizes.get(child) ?? Vec3.ONE).clone();
    }

    onEnable() {
        Billing.init();
        this.busy = false;
        this.showOffer();

        const popup = this.node.getChildByName("Popup");
        const dim = this.node.getChildByName("Black_Screen").getComponent(UIOpacity);
        Tween.stopAllByTarget(popup);
        Tween.stopAllByTarget(dim);
        popup.setScale(0, 0, 0);
        popup.children.forEach(child => {
            Tween.stopAllByTarget(child);
            child.setScale(0, 0, 0);
        });
        dim.opacity = 0;

        tween(dim)
            .to(0.2, { opacity: 255 })
            .call(() => {
                tween(popup)
                    .to(0.3, { scale: new Vec3(1, 1, 1) }, { easing: "backOut" })
                    .call(() => {
                        popup.children.forEach((child, index) => {
                            tween(child)
                                .delay(index * 0.08)
                                .to(0.3, { scale: this.sizeOf(child) }, { easing: "backOut" })
                                .start();
                        });
                    })
                    .start();
            })
            .start();
    }

    onDisable() {
        this.unscheduleAllCallbacks();
    }

    /** The offer: the title, the lines under the icon and the Buy button (with the store's price once known). */
    private showOffer() {
        this.setText("Popup/Title", this.offerTitle || "Remove Ads");
        this.setText("Popup/Info", this.offerInfo || "Play without ads!");
        this.setActive("Popup/Sub", true);
        this.setActive("Popup/Buy", true);
        this.showPrice(0);
    }

    /**
     * The Buy button's price, from Google Play (in the player's own currency). Until the store has loaded it shows
     * the last price seen (kept on the phone; the shop shows it too), or "Buy Now"; and it keeps checking for a few
     * seconds in case the store finishes loading while the popup is open.
     */
    private showPrice(attempt: number) {
        const id = Remove_Ads_Popup_Script.PRODUCT_ID;
        const live = Billing.available && Billing.isReady() ? Billing.getProduct(id)?.price ?? "" : "";
        if (live) localStorage.setItem(id, live);
        const price = live || localStorage.getItem(id) || "";
        this.setText("Popup/Buy/Label", price && price !== "--" ? `Buy ${price}` : "Buy Now");
        if (!live && Billing.available && attempt < 20) this.scheduleOnce(() => this.showPrice(attempt + 1), 0.5);
    }

    private getText(path: string): string {
        return this.node.getChildByPath(path)?.getComponent(Label)?.string ?? "";
    }

    private setActive(path: string, active: boolean) {
        const node = this.node.getChildByPath(path);
        if (node) node.active = active;
    }

    private setText(path: string, text: string) {
        const label = this.node.getChildByPath(path)?.getComponent(Label);
        if (label) label.string = text;
    }

    buyBtnClick() {
        Audio_Script.instance.play("pop");
        if (this.busy) return;

        if (!Billing.available) {
            console.warn("[Remove Ads] Billing unavailable. Must run on Android.");
            return;
        }

        this.busy = true;
        Billing.purchase(Remove_Ads_Popup_Script.PRODUCT_ID)
            .then(() => this.purchased())
            .catch((res) => {
                this.busy = false;
                // 7: the store says it's already bought (e.g. on another phone, or before a reinstall)
                if (res?.code === 7) {
                    this.purchased();
                } else {
                    console.error(`[Remove Ads] Purchase FAILED, code: ${res?.code}`);
                }
            });
    }

    /** Bought: saved, a thank-you, and the popup closes by itself. */
    private purchased() {
        Remove_Ads_Popup_Script.grant();
        if (!this.node.isValid || !this.node.activeInHierarchy) return;

        this.unscheduleAllCallbacks();
        Audio_Script.instance.play("yay");
        this.setText("Popup/Title", "Thank You!");
        this.setText("Popup/Info", "No more ads. Have fun!");
        this.setActive("Popup/Sub", false);
        this.setActive("Popup/Buy", false);
        this.scheduleOnce(() => this.closeBtnClick(false), 1.6);
    }

    closeBtnClick(withSound: any = true) {
        if (withSound !== false) Audio_Script.instance.play("pop");
        this.unscheduleAllCallbacks();

        const popup = this.node.getChildByName("Popup");
        const dim = this.node.getChildByName("Black_Screen").getComponent(UIOpacity);

        tween(dim)
            .to(0.2, { opacity: 0 })
            .start();

        tween(popup)
            .to(0.2, { scale: new Vec3(0, 0, 0) }, { easing: "backIn" })
            .call(() => {
                popup.children.forEach((child: Node) => {
                    Tween.stopAllByTarget(child);
                    child.setScale(0, 0, 0);
                });
                this.node.active = false;
            })
            .start();
    }
}

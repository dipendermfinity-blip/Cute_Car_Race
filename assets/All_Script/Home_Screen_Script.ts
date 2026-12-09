import { _decorator, Component, director, Node, sp, Tween, tween, UITransform, Vec3 } from 'cc';
import { Global_Script } from './Global_Script';
import { Audio_Script } from './Audio_Script';
const { ccclass, property } = _decorator;

@ccclass('Home_Screen_Script')
export class Home_Screen_Script extends Component {
    start() {
        this.moveCarAlongPath()

        let titleNode = this.node.getChildByPath("Title")

        Audio_Script.instance.play("CuteCarRace")
        titleNode.getComponent(sp.Skeleton).setAnimation(0, "Entry", false)

        titleNode.getComponent(sp.Skeleton).setCompleteListener((entry) => {
            if (entry.animation.name === "Entry") {
                titleNode.getComponent(sp.Skeleton).setAnimation(0, "Idle", true)
            }
        })

        tween(this.node.getChildByName("Play"))
            .to(0.5, { scale: new Vec3(0.9, 0.9, 0.9) })
            .to(0.5, { scale: new Vec3(1, 1, 1) })
            .union()
            .repeatForever()
            .start()
    }

    moveCarAlongPath() {
        let pathNode = this.node.getChildByName("Path");
        let carNode = this.node.getChildByName("Duck_Car");
        let uiTransform = this.node.getComponent(UITransform);

        if (!pathNode || !carNode || !uiTransform) return;

        let t = tween(carNode);

        const getAngle = (from: Vec3, to: Vec3): number => {
            let dir = new Vec3();
            Vec3.subtract(dir, to, from);
            let rad = Math.atan2(dir.y, dir.x);
            return rad * 180 / Math.PI;
        };

        const getSmoothAngle = (current: number, target: number): number => {
            let diff = target - current;

            while (diff > 180) diff -= 360;
            while (diff < -180) diff += 360;

            return current + diff;
        };

        let totalPoints = pathNode.children.length;

        let lastAngle = 0;

        for (let i = 1; i < totalPoints; i++) {
            let currentNode = pathNode.getChildByName(`point_${i}`);
            let nextNode = pathNode.getChildByName(`point_${i + 1}`);

            if (!currentNode || !nextNode) continue;

            let currentWorld = currentNode.getWorldPosition();
            let nextWorld = nextNode.getWorldPosition();

            let currentLocal = uiTransform.convertToNodeSpaceAR(currentWorld);
            let nextLocal = uiTransform.convertToNodeSpaceAR(nextWorld);

            let distance = Vec3.distance(currentLocal, nextLocal);
            let time = distance / 360;

            let rawAngle = getAngle(currentLocal, nextLocal);

            let smoothAngle = getSmoothAngle(lastAngle, rawAngle);
            lastAngle = smoothAngle;

            t.to(time, {
                position: nextLocal,
                eulerAngles: new Vec3(0, 0, smoothAngle)
            }, {
                easing: "linear"
            });
        }

        t.call(() => {
            let firstNode = pathNode.getChildByName("point_1");
            if (!firstNode) return;

            let firstWorld = firstNode.getWorldPosition();
            let firstLocal = uiTransform.convertToNodeSpaceAR(firstWorld);

            carNode.setPosition(firstLocal);
            carNode.setRotationFromEuler(0, 0, 0);

            lastAngle = 0;
        });

        t.union().repeatForever().start();
    }

    titleClick() {
        let titleNode = this.node.getChildByPath("Title")

        Tween.stopAllByTarget(titleNode)
        Audio_Script.instance.play("CuteCarRace")

        tween(titleNode)
            .to(0.1, { scale: new Vec3(0.9, 0.9, 1) })
            .to(0.1, { scale: new Vec3(1, 1, 1) })
            .start()

        if (titleNode.getComponent(sp.Skeleton).getCurrent(0).animation.name === "Idle") {
            titleNode.getComponent(sp.Skeleton).setAnimation(0, "Tap", false)

            titleNode.getComponent(sp.Skeleton).setCompleteListener((entry) => {
                if (entry.animation.name === "Tap") {
                    titleNode.getComponent(sp.Skeleton).setAnimation(0, "Idle", true)
                }
            })
        }
    }

    playBtnClick() {
        Tween.stopAllByTarget(this.node.getChildByName("Play"))
        this.node.getChildByName("Play").setScale(1, 1, 1)

        Audio_Script.instance.play("pop")

        tween(this.node.getChildByName("Play"))
            .to(0.1, { scale: new Vec3(0.9, 0.9, 0.9) })
            .to(0.1, { scale: new Vec3(1, 1, 1) })
            .call(() => {
                director.loadScene("Loading_Scene")
                Global_Script.Current_Level = "Car_Level_Screen";
                Global_Script.playScrollEntry = true;
            })
            .start()

    }

    crococdileClick() {
        Audio_Script.instance.play("Crocodile")
    }

    tigerClick() {
        Audio_Script.instance.play("Tiger")
    }
}


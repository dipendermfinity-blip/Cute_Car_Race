import { _decorator, Component, Node, AudioClip, AudioSource, game, resources, director } from 'cc';
import { Global_Script } from './Global_Script';

const { ccclass, property } = _decorator;

@ccclass('Audio_Script')
export class Audio_Script extends Component {


  audioNode;
  volume = 1
  isMute = false;
  isBgPlay = true;
  isLoaded = false;
  backgroundMusicSource: AudioSource | null = null;
  audioClipList: Map<string, AudioClip> = new Map();
  audioSourceMap: Map<string, AudioSource> = new Map();
  /** Plays the one-shot effects (several at once, overlapping: see oneShot). */
  private shotSource: AudioSource | null = null;
  /** When each one-shot effect last played (ms), so a burst of the same one doesn't stack up into a roar. */
  private lastShot: Map<string, number> = new Map();

  static _instance: Audio_Script | null = null;
  static get instance(): Audio_Script {
    if (!Audio_Script._instance) {
      Audio_Script._instance = new Audio_Script();
    }
    return Audio_Script._instance;
  }

  onLoad() {
    console.log("Persisting AudioManager node:", this.node);
    if (!this.isLoaded) {
      this.audioNode = new Node();
      director.addPersistRootNode(this.audioNode);
      this.loadAudioClips();
      this.isLoaded = true;
    }
  }

  loadAudioClips() {
    resources.loadDir("Sound", AudioClip, (err, assets) => {
      if (err) {
        console.error("Error loading sounds:", err);
        return;
      }
      assets.forEach(clip => {
        if (!this.audioClipList.has(clip.name)) {
          this.audioClipList.set(clip.name, clip);
          this.createAudioSource(clip);
        }
      });
    });
  }

  createAudioSource(clip: AudioClip) {
    const audioSource = this.audioNode.addComponent(AudioSource);
    audioSource.playOnAwake = false;
    audioSource.clip = clip;
    if (this.node) {
      console.log(`Added ${clip.name} to AudioManager`);
    }
    else {
      console.warn("AudioManager node is null! Audio source not added.");
    }
    this.audioSourceMap.set(clip.name, audioSource);
  }

  // Music at 0 pauses the track outright: volume 0 alone still leaves it playing, and some audio backends ignore volume
  muteBg() {
    this.isBgPlay = false;
    if (this.backgroundMusicSource) {
      this.backgroundMusicSource.volume = 0;
      this.backgroundMusicSource.pause();
    }
  }

  unMuteBg() {
    this.isBgPlay = true;
    if (this.backgroundMusicSource) {
      this.backgroundMusicSource.volume = Global_Script.Music;
      if (!this.backgroundMusicSource.playing) {
        this.backgroundMusicSource.play();
      }
    }
  }

  unMute() {
    this.isMute = false;
    this.SetAllValue(true);
  }

  mute() {
    this.SetAllValue(false);
    this.isMute = true;
  }

  SetAllValue(Myvalue) {
    if (Myvalue == true) {
      this.audioSourceMap.forEach((audioSource, name) => {
        if (audioSource.playing) {
          if (this.backgroundMusicSource != null && this.backgroundMusicSource.name == name) { }
          else {
            audioSource.volume = Global_Script.Sound;
          }
        }
      });
    }
    else {
      this.audioSourceMap.forEach((audioSource, name) => {
        if (audioSource.playing) {
          if (this.backgroundMusicSource != null && this.backgroundMusicSource.name == name) { }
          else {
            audioSource.volume = 0;
          }
        }
      });
    }
  }

  play(name: string, loop = false, volume = 1) {
    if (this.isMute) {
      return;
    }
    const audioSource = this.audioSourceMap.get(name);
    if (audioSource) {
      audioSource.loop = loop;
      // volume: share of the sound effects volume (1 = full)
      audioSource.volume = Global_Script.Sound * volume;
      audioSource.play();
    }
    else {
      console.warn(`Audio clip "${name}" not found`);
    }
  }

  playBackgroundMusic(name: string, volume = 0.2) {
    if (this.backgroundMusicSource) {
      this.backgroundMusicSource.stop();
    }
    const audioSource = this.audioSourceMap.get(name);
    if (audioSource) {
      audioSource.loop = true;
      audioSource.volume = Global_Script.Music;
      this.backgroundMusicSource = audioSource;
      this.backgroundMusicSource.name = name;
      // Keep it silent if the player has turned music off; unMuteBg starts it later
      if (Global_Script.Music > 0) {
        audioSource.play();
        this.isBgPlay = true;
      } else {
        this.isBgPlay = false;
      }
    }
    else {
      console.warn(`Background music "${name}" not found`);
    }
  }

  stopBackgroundMusic() {
    if (this.backgroundMusicSource) {
      this.backgroundMusicSource.stop();
      console.log("Stopped background music.");
    }
  }

  /** Stops every sound effect (not the music), except any named in `keep`. */
  StopAll(keep: string[] = []) {
    this.audioSourceMap.forEach((audioSource, name) => {
      if (audioSource.playing) {
        if (this.backgroundMusicSource != null && this.backgroundMusicSource.name == name) { }
        else if (keep.indexOf(name) >= 0) { }
        else {
          audioSource.stop();
        }
      }
    });
  }

  /**
   * A one-shot effect, picked at random from its variants (`name_1`, `name_2`...; or `name` itself), played over
   * anything already playing, even itself. The variants keep repeated sounds (landings, splashes, knocks) from
   * sounding the same every time.
   * @param volume  share of the sound effects volume (1 = full)
   * @param gapMs   the same effect won't play again within this long
   */
  oneShot(name: string, volume = 1, gapMs = 60) {
    if (this.isMute || Global_Script.Sound <= 0 || volume <= 0) return;
    const now = Date.now();
    if (now - (this.lastShot.get(name) ?? 0) < gapMs) return;
    const clip = this.pickClip(name);
    if (!clip) return;
    this.lastShot.set(name, now);
    if (!this.shotSource || !this.shotSource.isValid) {
      this.shotSource = this.audioNode.addComponent(AudioSource);
      this.shotSource.playOnAwake = false;
    }
    this.shotSource.playOneShot(clip, Math.min(1, Global_Script.Sound * volume));
  }

  /** A clip by name, or one of its numbered variants at random. */
  pickClip(name: string): AudioClip | null {
    let n = 0;
    while (this.audioClipList.has(`${name}_${n + 1}`)) n++;
    if (n > 0) return this.audioClipList.get(`${name}_${1 + Math.floor(Math.random() * n)}`);
    return this.audioClipList.get(name) ?? null;
  }

  stop(name: string) {
    const audioSource = this.audioSourceMap.get(name);
    if (audioSource) {
      audioSource.stop();
    }
  }

}
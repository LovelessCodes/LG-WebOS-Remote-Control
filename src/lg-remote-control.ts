import { HomeAssistant } from "custom-card-helpers";
import type { HassEntity } from "home-assistant-js-websocket";
import { html, LitElement } from "lit";
import { customElement } from "lit/decorators.js";

import "./editor";
import { CARD_TAG_NAME, CARD_VERSION, EDITOR_CARD_TAG_NAME } from "./const";
import { HoldRepeatController } from "./hold-repeat-controller";
import {
  lineOutIcon,
  amazonIcon,
  tvOpticIcon,
  daznIcon,
  disneyIcon,
  tvHeadphonesIcon,
  arcIcon,
  opticIcon,
  nowTvIcon,
} from "./icons";
import { remoteStyles } from "./lg-remote-control.styles";
import { HomeAssistantFixed, WindowWithCards } from "./types";
import { getMediaPlayerEntitiesByPlatform, substituteValue } from "./utils";

interface LgRemoteConfig {
  entity: string;
  ampli_entity?: string;
  mac?: string;
  name?: string;
  tv_name_color?: string;
  dimensions?: { scale?: number; border_width?: string };
  colors?: { background?: string; border?: string; buttons?: string; text?: string };
  repeat?: {
    delay?: number;
    interval?: number;
    volume_delay?: number;
    volume_interval?: number;
    debug?: boolean;
    home_long_press?: number;
    ok_long_press?: number;
    key_long_press?: number;
  };
  hold_delay?: number;
  hold_interval?: number;
  debug?: boolean;
  keys?: Record<string, { service: string; data?: Record<string, unknown> }>;
  sources?: Array<{ name: string; icon: string }>;
  channels?: unknown;
  color_buttons?: boolean;
}

const line1 = "  LG WebOS Remote Control Card  ";
const line2 = `  version: ${CARD_VERSION}  `;
/* eslint no-console: 0 */
if (!(window as any).__LG_REMOTE_LOGGED__) {
  console.info(
    `%c${line1}\n%c${line2}`,
    "color: orange; font-weight: bold; background: black",
    "color: white; font-weight: bold; background: dimgray",
  );
  (window as any).__LG_REMOTE_LOGGED__ = true;
}
const windowWithCards = window as unknown as WindowWithCards;
windowWithCards.customCards = windowWithCards.customCards || [];
if (!windowWithCards.customCards.some((c: any) => c?.type === CARD_TAG_NAME)) {
  windowWithCards.customCards.push({
    type: CARD_TAG_NAME,
    name: "LG WebOS Remote Control Card",
    preview: true,
    description: "Remote control card for LG WebOS TV devices",
  });
}

@customElement(CARD_TAG_NAME)
export class LgRemoteControl extends LitElement {
  /*
   * `declare` matters: these are reactive (they are in `properties` below), and
   * a field declaration would be emitted as an own property that shadows the
   * accessor Lit installs on the prototype, so assignments would never request
   * an update. With `declare` the declaration is erased and the accessor works.
   */
  declare public hass: HomeAssistant;
  declare public config: LgRemoteConfig;
  declare private _show_inputs: boolean;
  declare private _show_sound_output: boolean;
  declare private _show_text: boolean;
  declare private _show_keypad: boolean;
  declare private _show_vol_text: boolean;
  declare private volume_value: number;
  declare private soundOutput: string;
  declare private output_entity: string;
  declare private _text_value: string;
  private _text_synced = "";
  private _text_syncing = false;
  private _text_resync = false;
  private _text_composing = false;
  private _text_sync_promise: Promise<void> | undefined;
  private valueDisplayTimeout: ReturnType<typeof setTimeout> | undefined;
  private keyLongPressTimer: ReturnType<typeof setTimeout> | undefined;
  private keyLongPressStartedAt = 0;
  private keyLongPressSuppressedKey: string | null = null;
  private keyLongPressSuppressUntil = 0;
  private homeIsLongPress: boolean = false;
  private homeLongPressTimer: ReturnType<typeof setTimeout> | undefined;
  private okIsLongPress: boolean = false;
  private okPointerCancelled: boolean = false;
  private okPointerDownAt = 0;
  private okLongPressTimer: ReturnType<typeof setTimeout> | undefined;
  private okIgnoreClickUntil = 0;
  private _directionCtrl!: HoldRepeatController;
  private _volumeCtrl!: HoldRepeatController;

  static getConfigElement() {
    // Create and return an editor element
    return document.createElement(EDITOR_CARD_TAG_NAME);
  }

  public static getStubConfig(hass: HomeAssistantFixed) {
    let entities = getMediaPlayerEntitiesByPlatform(hass, "webostv");
    if (entities.length === 0) {
      entities = Object.keys(hass.entities).filter((e) => e.startsWith("media_player."));
    }
    const entity = entities.length > 0 ? entities[0] : "media_player.lg_webos_smart_tv";
    return {
      type: `custom:${CARD_TAG_NAME}`,
      entity: entity,
    };
  }

  static readonly iconMapping = {
    disney: disneyIcon(),
    dazn: daznIcon(),
    nowtv: nowTvIcon(),
    amazon: amazonIcon(),
  } as const;

  static get properties() {
    return {
      hass: {},
      config: {},
      _show_inputs: { state: true },
      _show_sound_output: { state: true },
      _show_text: { state: true },
      _show_keypad: { state: true },
      _show_vol_text: { state: true },
      volume_value: { state: true },
      soundOutput: { state: true },
      output_entity: { state: true },
      _text_value: { state: true },
    };
  }

  protected shouldUpdate(changed: Map<string, unknown>): boolean {
    // internal state must always re-render
    if (
      changed.has("_show_inputs") ||
      changed.has("_show_sound_output") ||
      changed.has("_show_text") ||
      changed.has("_show_keypad") ||
      changed.has("_show_vol_text") ||
      changed.has("volume_value") ||
      changed.has("soundOutput") ||
      changed.has("output_entity") ||
      changed.has("_text_value") ||
      changed.has("config")
    )
      return true;
    if (!changed.has("hass")) return super.shouldUpdate(changed);
    const oldHass: any = changed.get("hass");
    if (!oldHass) return true;
    const keys = [this.config?.entity, this.config?.ampli_entity].filter(Boolean);
    for (const k of keys) if (oldHass.states?.[k] !== this.hass.states?.[k]) return true;
    return false;
  }

  constructor() {
    super();
    this._show_inputs = false;
    this._show_sound_output = false;
    this._show_text = false;
    this._show_keypad = false;
    this._show_vol_text = false;
    this.volume_value = 0;
    this.soundOutput = "";
    this._text_value = "";
    this._text_synced = "";
    this._text_syncing = false;
    this._text_resync = false;
    this._text_composing = false;
    this._text_sync_promise = undefined;
    this._directionCtrl = new HoldRepeatController(
      () => this._repeatDelay,
      () => this._repeatInterval,
      (k) => this._button(k),
      (...a) => this._debugLog(...a),
    );
    this._volumeCtrl = new HoldRepeatController(
      () => this._volumeDelay,
      () => this._volumeInterval,
      (k) => this._updateVolume(k),
      (...a) => this._debugLog(...a),
    );
  }

  render() {
    if (!this.hass || !this.config?.entity) return html``;
    const stateObj = this.hass.states[this.config.entity];
    if (!stateObj) {
      return html`<ha-card style="padding:16px;color:var(--error-color)"
        >Entity not found: ${this.config.entity}</ha-card
      >`;
    }
    const {
      borderWidth,
      remoteWidth,
      backgroundColor,
      borderColor,
      buttonColor,
      textColor,
      tvNameColor,
      mac,
    } = this._derivedStyles;

    return html`
      <div class="card">
        <div
          class="page"
          style="box-sizing: border-box; --remote-button-color: ${buttonColor}; --remote-text-color: ${textColor}; --remote-color: ${backgroundColor}; --remotewidth: ${remoteWidth};  --main-border-color: ${borderColor}; --main-border-width: ${borderWidth}"
          @pointerdown=${(e: PointerEvent) => this._onLongPressPointerDown(e)}
          @pointerup=${(e: PointerEvent) => this._onLongPressPointerUp(e)}
          @pointercancel=${(e: PointerEvent) => this._onLongPressPointerCancel(e)}
          @pointerleave=${(e: PointerEvent) => this._onLongPressPointerCancel(e)}
        >
          ${this._renderTitle(tvNameColor)} ${this._renderPower(stateObj, mac, textColor, remoteWidth)}
          ${this._renderCenter(stateObj, backgroundColor)} ${this._renderSources()} ${this._renderColorButtons()} ${this._renderVolumeChannel(stateObj)} ${this._renderMediaControls()}
                        </div>
        </div>
      </div>
    `;
  }

  private get _derivedStyles() {
    const scale = Math.max(0.5, Math.min(2, Number(this.config?.dimensions?.scale ?? 1) || 1));
    return {
      borderWidth: this.config?.dimensions?.border_width ?? "1px",
      remoteWidth: Math.round(scale * 260) + "px",
      tvNameColor: this.config?.tv_name_color ?? "var(--primary-text-color)",
      backgroundColor:
        this.config?.colors?.background ??
        "var(--ha-card-background, var(--card-background-color, white) )",
      borderColor: this.config?.colors?.border ?? "var(--primary-text-color)",
      buttonColor: this.config?.colors?.buttons ?? "var(--secondary-background-color)",
      textColor: this.config?.colors?.text ?? "var(--primary-text-color)",
      mac: this.config?.mac,
    };
  }
  private _renderSources() {
    if (this.config.sources?.length) {
      return html`<div class="grid-container-source">
        ${this.config.sources.map(
          (source: any) =>
            html`<button class="btn_source ripple" @click=${() => this._select_source(source.name)}>
              ${LgRemoteControl.getIcon(source.icon)}
            </button>`,
        )}
      </div>`;
    }
    return html`<div class="grid-container-source">
      <button class="btn_source ripple" @click=${() => this._select_source("Netflix")}>
        <ha-icon style="height: 70%; width: 70%;" icon="mdi:netflix" />
      </button>
      <button class="btn_source ripple" @click=${() => this._select_source("Prime Video")}>
        ${amazonIcon()}
      </button>
      <button class="btn_source ripple" @click=${() => this._select_source("Disney+")}>
        ${disneyIcon()}
      </button>
      <button class="btn_source ripple" @click=${() => this._select_source("DAZN")}>
        ${daznIcon()}
      </button>
    </div>`;
  }

  private _renderColorButtons() {
    if (!this.config.color_buttons) return html``;
    return html`<div class="grid-container-color_btn">
      ${(["red", "green", "yellow", "blue"] as const).map(
        (c) =>
          html`<button
            class="btn-color ripple"
            data-long-press-key=${c.toUpperCase()}
            style="background-color: ${c}; height: calc(var(--remotewidth) / 12);"
            @click=${() => this._button(c.toUpperCase())}
          ></button>`,
      )}
    </div>`;
  }

  private _renderVolumeChannel(stateObj: any) {
    const muted = stateObj.attributes.is_volume_muted === true;
    return html`<div class="grid-container-volume-channel-control">
      <button class="btn ripple" id="plusButton" style="border-radius: 50% 50% 0px 0px; margin: 0px auto 0px auto; height: 100%; touch-action: none;" @pointerdown=${(e: PointerEvent) => this._onVolumePointerDown("volume_up", e)} @pointerup=${(e: PointerEvent) => this._onVolumePointerUp(e)} @pointercancel=${(e: PointerEvent) => this._onVolumePointerCancel(e)} @pointerleave=${(e: PointerEvent) => this._onVolumePointerCancel(e)} @click=${(e: Event) => this._onVolumeClick("volume_up", e)}><ha-icon icon="mdi:plus" /></button>
      <button class="btn-flat flat-high ripple" id="homeButton" style="margin-top: 0px; height: 50%; touch-action: none;" @pointerdown=${(e: PointerEvent) => this._homePointerDown(e)} @pointerup=${(e: PointerEvent) => this._homePointerUp(e)} @pointercancel=${(e: PointerEvent) => this._homePointerCancel(e)} @pointerleave=${(e: PointerEvent) => this._homePointerCancel(e)}><ha-icon icon="mdi:home"></ha-icon></button>
      <button class="btn ripple" style="border-radius: 50% 50% 0px 0px; margin: 0px auto 0px auto; height: 100%;" @click=${() => this._button("CHANNELUP")}><ha-icon icon="mdi:chevron-up" /></button>
      <button class="btn" style="border-radius: 0px; cursor: default; margin: 0px auto 0px auto; height: 100%;"><ha-icon icon="${muted ? "mdi:volume-off" : "mdi:volume-high"}" /></button>
      <button class="btn ripple" data-long-press-key="MUTE" style="color:${muted ? "red" : ""}; height: 100%;" @click=${() => this._button("MUTE")}><span class="${muted ? "blink" : ""}"><ha-icon icon="mdi:volume-mute"></span></button>
      <button class="btn" style="border-radius: 0px; cursor: default; margin: 0px auto 0px auto; height: 100%;"><ha-icon icon="mdi:volume-medium" /></button>
      <button class="btn ripple" id="minusButton" style="border-radius: 0px 0px 50% 50%; margin: 0px auto 0px auto; height: 100%; touch-action: none;" @pointerdown=${(e: PointerEvent) => this._onVolumePointerDown("volume_down", e)} @pointerup=${(e: PointerEvent) => this._onVolumePointerUp(e)} @pointercancel=${(e: PointerEvent) => this._onVolumePointerCancel(e)} @pointerleave=${(e: PointerEvent) => this._onVolumePointerCancel(e)} @click=${(e: Event) => this._onVolumeClick("volume_down", e)}><ha-icon icon="mdi:minus" /></button>
      <button class="btn-flat flat-high ripple" data-long-press-key="INFO" style="margin-bottom: 0px; height: 50%;" @click=${() => this._button("INFO")}><ha-icon icon="mdi:information-variant" /></button>
      <button class="btn ripple" style="border-radius: 0px 0px 50% 50%;  margin: 0px auto 0px auto; height: 100%;" @click=${() => this._button("CHANNELDOWN")}><ha-icon icon="mdi:chevron-down" /></button>
    </div>`;
  }

  private _renderMediaControls() {
    return html`<div class="grid-container-media-control">
      <button
        class="btn-flat flat-low ripple"
        data-long-press-key="PLAY"
        @click=${() => this._command("PLAY", "media.controls/play")}
      >
        <ha-icon icon="mdi:play" />
      </button>
      <button
        class="btn-flat flat-low ripple"
        data-long-press-key="PAUSE"
        @click=${() => this._command("PAUSE", "media.controls/pause")}
      >
        <ha-icon icon="mdi:pause" />
      </button>
      <button
        class="btn-flat flat-low ripple"
        data-long-press-key="STOP"
        @click=${() => this._command("STOP", "media.controls/stop")}
      >
        <ha-icon icon="mdi:stop" />
      </button>
      <button
        class="btn-flat flat-low ripple"
        data-long-press-key="REWIND"
        @click=${() => this._command("REWIND", "media.controls/rewind")}
      >
        <ha-icon icon="mdi:skip-backward" />
      </button>
      <button
        class="btn-flat flat-low ripple"
        data-long-press-key="RECORD"
        style="color: red;"
        @click=${() => this._command("RECORD", "media.controls/Record")}
      >
        <ha-icon icon="mdi:record" />
      </button>
      <button
        class="btn-flat flat-low ripple"
        data-long-press-key="FAST_FORWARD"
        @click=${() => this._command("FAST_FORWARD", "media.controls/fastForward")}
      >
        <ha-icon icon="mdi:skip-forward" />
      </button>
    </div>`;
  }

  private _renderTitle(color: string) {
    return this.config?.name
      ? html`<div class="tv_title" style="color:${color}">${this.config.name}</div>`
      : "";
  }
  private _renderPower(stateObj: any, mac: string, textColor: string, remoteWidth: string) {
    return html`<div class="grid-container-power" style="--remotewidth: ${remoteWidth}">
      <button type="button" class="btn-flat flat-high ripple" @click=${() => this._channelList()}>
        <ha-icon icon="mdi:format-list-numbered" />
      </button>
      ${
        ["off", "unavailable"].includes(stateObj.state)
          ? html`<button
              type="button"
              class="btn ripple"
              data-long-press-key="POWER"
              aria-label="Power on"
              @click=${() => this._media_player_turn_on(mac)}
            >
              <ha-icon icon="mdi:power" style="color: ${textColor};" />
            </button>`
          : html`<button
              type="button"
              class="btn ripple"
              data-long-press-key="POWER"
              aria-label="Power off"
              @click=${() => this._media_player_service("POWER", "turn_off")}
            >
              <ha-icon icon="mdi:power" style="color: red;" />
            </button>`
      }
      <button
        type="button"
        class="btn-flat flat-high ripple"
        @click=${() => (this._show_keypad = !this._show_keypad)}
      >
        123
      </button>
    </div>`;
  }
  private _renderCenter(stateObj: any, backgroundColor: string) {
    if (this._show_inputs) return this._renderInputs(stateObj);
    if (this._show_sound_output) return this._renderSound(stateObj);
    if (this._show_keypad) return this._renderKeypad();
    return this._renderDpad(backgroundColor);
  }
  private _renderInputs(stateObj: any) {
    return html`<div class="grid-container-input">
      <div class="shape-input">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 130">
          <path
            d="m 187 43 a 30 30 0 0 0 60 0 a 30 30 0 0 0 -60 0 M 148 12 a 30 30 0 0 1 30 30 a 40 40 0 0 0 40 40 a 30 30 0 0 1 30 30 v 18 h -236 v -88 a 30 30 0 0 1 30 -30"
            fill="var(--remote-button-color)"
            stroke="#000000"
            stroke-width="0"
          />
        </svg>
      </div>
      <button
        type="button"
        class="ripple bnt-input-back"
        @click=${() => (this._show_inputs = false)}
      >
        <ha-icon icon="mdi:undo-variant" />
      </button>
      <p class="source_text"><b>SOURCE</b></p>
      <div class="grid-item-input">
        ${(stateObj.attributes.source_list ?? []).map(
          (source) =>
            html`<button
              type="button"
              class="${stateObj.attributes.source === source ? "btn-input-on" : "btn-input ripple overlay"}"
              @click=${() => {
                this._select_source(source);
                this._show_inputs = false;
              }}
            >
              ${source}
            </button>`,
        )}
      </div>
    </div>`;
  }
  private _renderSound(stateObj: any) {
    const so = stateObj.attributes.sound_output;
    const items: Array<{ val: string; cls: string; label: string; icon?: unknown }> = [
      {
        val: "tv_speaker",
        cls: "tv",
        label: "TV Speaker",
        icon: html`<ha-icon class="icon_source" icon="mdi:television-classic"></ha-icon>`,
      },
      { val: "tv_external_speaker", cls: "tv-opt", label: "TV + Optic", icon: tvOpticIcon() },
      {
        val: "tv_speaker_headphone",
        cls: "tv-phone",
        label: "TV + H-Phone",
        icon: tvHeadphonesIcon(),
      },
      { val: "external_optical", cls: "opt", label: "Optical", icon: opticIcon() },
      { val: "external_arc", cls: "hdmi", label: "HDMI", icon: arcIcon() },
      { val: "lineout", cls: "line", label: "Lineout", icon: lineOutIcon() },
      {
        val: "headphone",
        cls: "phone",
        label: "HeadPhone",
        icon: html`<ha-icon icon="mdi:headphones"></ha-icon>`,
      },
      {
        val: "bt_soundbar",
        cls: "bluetooth",
        label: "Bluetooth",
        icon: html`<ha-icon icon="mdi:bluetooth"></ha-icon>`,
      },
    ];
    const shape = html`<div class="shape-sound">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 260">
        <path
          d="m 13 43 a 30 30 0 0 0 60 0 a 30 30 0 0 0 -60 0 M 130 12 h 88 a 30 30 0 0 1 30 30 v 188 a 30 30 0 0 1 -30 30 h -176 a 30 30 0 0 1 -30 -30 v -117 a 30 30 0 0 1 30 -30 a 40 40 0 0 0 41 -41 a 30 30 0 0 1 30 -30 z "
          fill="var(--remote-button-color)"
          stroke="#000000"
          stroke-width="0"
        />
      </svg>
    </div>`;
    const back = html`<button
      type="button"
      class="bnt-sound-back ripple"
      @click=${() => (this._show_sound_output = false)}
    >
      <ha-icon icon="mdi:undo-variant" />
    </button>`;
    if (this._show_text) {
      return html`<div class="grid-container-sound">
        ${shape}${back}<button
          type="button"
          class="btn_soundoutput ripple"
          @click=${() => (this._show_text = false)}
        >
          SOUND</button
        >${items.map((i) => html`<button type="button" class="${so === i.val ? "btn_sound_on " + i.cls + " bnt_sound_text_width" : "btn_sound_off " + i.cls + " bnt_sound_text_width ripple overlay"}" @click=${() => this._select_sound_output(i.val)}>${i.label}</button>`)}
      </div>`;
    }
    return html`<div class="grid-container-sound">
      ${shape}${back}<button
        type="button"
        class="sound_icon_text ripple"
        @click=${() => (this._show_text = true)}
      >
        <ha-icon icon="mdi:speaker"></ha-icon></button
      >${items.map((i) => html`<button type="button" class="${so === i.val ? "btn_sound_on " + i.cls + " bnt_sound_icon_width" : "btn_sound_off " + i.cls + " bnt_sound_icon_width ripple overlay"}" @click=${() => this._select_sound_output(i.val)}>${i.icon ?? i.label}</button>`)}
    </div>`;
  }
  private _renderKeypad() {
    return html`<div class="keypad-panel">
      <div class="keypad-text-row">
        <input
          class="keypad-text"
          type="text"
          placeholder="Type on TV"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          .value=${this._text_value}
          @input=${(e: Event) => this._onTextInput(e)}
          @compositionstart=${() => (this._text_composing = true)}
          @compositionend=${() => {
            this._text_composing = false;
            void this._syncText();
          }}
          @keydown=${(e: KeyboardEvent) => this._onTextKeyDown(e)}
        />
      </div>
      <div class="grid-container-keypad">
        ${["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(
          (n) => html`<button
            type="button"
            class="btn-keypad ripple"
            data-long-press-key=${n}
            @click=${() => this._button(n)}
          >
            ${n}
          </button>`,
        )}<button
          type="button"
          class="btn-keypad ripple"
          aria-label="Backspace"
          @click=${() => this._deleteText()}
        >
          <ha-icon icon="mdi:backspace-outline" /></button
        ><button
          type="button"
          class="btn-keypad ripple"
          data-long-press-key="0"
          @click=${() => this._button("0")}
        >
          0</button
        ><button
          type="button"
          class="btn-keypad ripple"
          aria-label="Enter"
          @click=${() => this._enterText()}
        >
          <ha-icon icon="mdi:keyboard-return" />
        </button>
      </div>
    </div>`;
  }
  private _onTextInput(e: Event) {
    this._text_value = (e.target as HTMLInputElement).value;
    if ((e as InputEvent).isComposing || this._text_composing) return;
    void this._syncText();
  }

  private _onTextKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      void this._enterText();
    }
  }

  private _commonPrefixLength(a: string, b: string): number {
    const max = Math.min(a.length, b.length);
    let i = 0;
    while (i < max && a[i] === b[i]) i++;
    return i;
  }

  /*
   * Types the input box into the TV as it changes, the way Glasshouse's
   * keyboard box does: only the part that changed is sent, deleting what was
   * removed before inserting the new suffix. Calls are awaited in order, so a
   * later edit is folded into the next diff instead of racing the TV.
   */
  private _syncText(): Promise<void> {
    if (this._text_composing) return Promise.resolve();
    if (this._text_syncing) {
      this._text_resync = true;
      return this._text_sync_promise ?? Promise.resolve();
    }
    this._text_syncing = true;
    this._text_sync_promise = (async () => {
      try {
        do {
          this._text_resync = false;
          await this._syncTextOnce();
        } while (this._text_resync);
      } finally {
        this._text_syncing = false;
        this._text_sync_promise = undefined;
      }
    })();
    return this._text_sync_promise;
  }

  private async _syncTextOnce() {
    const current = this._text_value;
    if (current === this._text_synced) return;
    const prefix = this._commonPrefixLength(this._text_synced, current);
    const deleteCount = this._text_synced.length - prefix;
    const text = current.slice(prefix);
    if (deleteCount > 0) {
      this._debugLog(`text delete ${deleteCount}`);
      if (!(await this._textDelete(deleteCount))) return;
      // These characters are gone from the TV's field even if the insert fails.
      this._text_synced = this._text_synced.slice(0, prefix);
    }
    if (text) {
      this._debugLog(`text send ${text.length} chars`);
      if (!(await this._textInsert(text))) return;
    }
    this._text_synced = current;
  }

  private _textInsert(text: string): Promise<boolean> {
    return this.callServiceFromConfig(
      "TEXT_SEND",
      "webostv.command",
      {
        entity_id: this.config.entity,
        command: "com.webos.service.ime/insertText",
        payload: { text },
      },
      text,
    );
  }

  private _textDelete(count: number): Promise<boolean> {
    return this.callServiceFromConfig(
      "TEXT_DELETE",
      "webostv.command",
      {
        entity_id: this.config.entity,
        command: "com.webos.service.ime/deleteCharacters",
        payload: { count },
      },
      count,
    );
  }

  private _deleteText() {
    if (!this._text_value) return;
    this._text_value = this._text_value.slice(0, -1);
    void this._syncText();
  }

  private async _enterText() {
    await this._syncText();
    if (this._text_value !== this._text_synced) return;
    const ok = await this.callServiceFromConfig("TEXT_ENTER", "webostv.command", {
      entity_id: this.config.entity,
      command: "com.webos.service.ime/sendEnterKey",
      payload: {},
    });
    if (!ok) return;
    this._text_value = "";
    this._text_synced = "";
  }

  private _renderDpad(backgroundColor: string) {
    return html`<div class="grid-container-cursor">
      <div class="shape">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 79">
          <path
            d="m 30 15 a 10 10 0 0 1 20 0 a 15 15 0 0 0 15 15 a 10 10 0 0 1 0 20 a 15 15 0 0 0 -15 15 a 10 10 0 0 1 -20 0 a 15 15 0 0 0 -15 -15 a 10 10 0 0 1 0 -20 a 15 15 0 0 0 15 -15"
            fill="var(--remote-button-color)"
            stroke="#000000"
            stroke-width="0"
          />
        </svg>
      </div>
      <button
        type="button"
        class="btn ripple item_sound"
        @click=${() => (this._show_sound_output = true)}
      >
        <ha-icon icon="mdi:speaker" />
      </button>
      <button
        type="button"
        class="btn ripple item_up"
        style="background-color: transparent; touch-action: none;"
        @pointerdown=${(e: PointerEvent) => this._onDirectionPointerDown("UP", e)}
        @pointerup=${(e: PointerEvent) => this._onDirectionPointerUp(e)}
        @pointercancel=${(e: PointerEvent) => this._onDirectionPointerCancel(e)}
        @pointerleave=${(e: PointerEvent) => this._onDirectionPointerCancel(e)}
        @click=${(e: Event) => this._onDirectionClick("UP", e)}
      >
        <ha-icon icon="mdi:chevron-up" />
      </button>
      <button
        type="button"
        class="btn ripple item_input"
        @click=${() => (this._show_inputs = true)}
      >
        <ha-icon icon="mdi:import" />
      </button>
      <button
        type="button"
        class="btn ripple item_2_sx"
        style="background-color: transparent; touch-action: none;"
        @pointerdown=${(e: PointerEvent) => this._onDirectionPointerDown("LEFT", e)}
        @pointerup=${(e: PointerEvent) => this._onDirectionPointerUp(e)}
        @pointercancel=${(e: PointerEvent) => this._onDirectionPointerCancel(e)}
        @pointerleave=${(e: PointerEvent) => this._onDirectionPointerCancel(e)}
        @click=${(e: Event) => this._onDirectionClick("LEFT", e)}
      >
        <ha-icon icon="mdi:chevron-left" />
      </button>
      <button
        type="button"
        class="ok_button ripple item_2_c"
        style="border: solid 2px ${backgroundColor}; touch-action: none;"
        @pointerdown=${(e: PointerEvent) => this._okPointerDown(e)}
        @pointerup=${(e: PointerEvent) => this._okPointerUp(e)}
        @pointercancel=${(e: PointerEvent) => this._okPointerCancel(e)}
        @pointerleave=${(e: PointerEvent) => this._okPointerCancel(e)}
        @click=${(e: Event) => this._okClick(e)}
      >
        ${this._show_vol_text ? this.volume_value : "OK"}
      </button>
      <button
        type="button"
        class="btn ripple item_right"
        style="background-color: transparent; touch-action: none;"
        @pointerdown=${(e: PointerEvent) => this._onDirectionPointerDown("RIGHT", e)}
        @pointerup=${(e: PointerEvent) => this._onDirectionPointerUp(e)}
        @pointercancel=${(e: PointerEvent) => this._onDirectionPointerCancel(e)}
        @pointerleave=${(e: PointerEvent) => this._onDirectionPointerCancel(e)}
        @click=${(e: Event) => this._onDirectionClick("RIGHT", e)}
      >
        <ha-icon icon="mdi:chevron-right" />
      </button>
      <button
        type="button"
        class="btn ripple item_back"
        data-long-press-key="BACK"
        aria-label="Back"
        @click=${() => this._button("BACK")}
      >
        <ha-icon icon="mdi:undo-variant" />
      </button>
      <button
        type="button"
        class="btn ripple item_down"
        style="background-color: transparent; touch-action: none;"
        @pointerdown=${(e: PointerEvent) => this._onDirectionPointerDown("DOWN", e)}
        @pointerup=${(e: PointerEvent) => this._onDirectionPointerUp(e)}
        @pointercancel=${(e: PointerEvent) => this._onDirectionPointerCancel(e)}
        @pointerleave=${(e: PointerEvent) => this._onDirectionPointerCancel(e)}
        @click=${(e: Event) => this._onDirectionClick("DOWN", e)}
      >
        <ha-icon icon="mdi:chevron-down" />
      </button>
      <button
        type="button"
        class="btn ripple item_exit"
        data-long-press-key="EXIT"
        aria-label="Exit"
        @click=${() => this._button("EXIT")}
      >
        EXIT
      </button>
    </div>`;
  }

  _channelList() {
    const popupEvent = new Event("ll-custom", { bubbles: true, cancelable: false, composed: true });
    (popupEvent as any).detail = {
      browser_mod: {
        service: "browser_mod.popup",
        data: {
          content: {
            type: "custom:card-channel-pad",
            entity: this.config.entity,
            channels: this.config.channels,
          },
          title: " ",
          size: "wide",
          style: "--popup-border-radius: 15px;",
        },
      },
    };
    const ha =
      (this.getRootNode() as any)?.host ?? this.ownerDocument.querySelector("home-assistant");
    if (ha) ha.dispatchEvent(popupEvent);
    else this.dispatchEvent(popupEvent);
  }

  _button(button) {
    this.callServiceFromConfig(button, "webostv.button", {
      entity_id: this.config.entity,
      button: button,
    });
  }

  _command(button, command) {
    this.callServiceFromConfig(button, "webostv.command", {
      entity_id: this.config.entity,
      command: command,
    });
  }

  _media_player_turn_on(mac) {
    if (this.config.mac) {
      this.hass.callService("wake_on_lan", "send_magic_packet", {
        mac: mac,
      });
    } else {
      this._media_player_service("POWER", "turn_on");
    }
  }

  _media_player_service(button, service) {
    this.callServiceFromConfig(button, `media_player.${service}`, {
      entity_id: this.config.entity,
    });
  }

  firstUpdated(changedProperties) {
    super.firstUpdated(changedProperties);
    this.shadowRoot?.addEventListener("click", this._onLongPressClickCapture, true);
    // volume hold now handled via pointer events in template (_onVolumePointerDown etc.)
    // kept for future init if needed; no legacy mousedown/touch listeners (removed to avoid double-fire)
    this._debugLog(
      `firstUpdated volume hold: delay=${this._volumeDelay} interval=${this._volumeInterval}`,
    );
  }

  private _syncVolumeState() {
    const stateObj = this.hass?.states?.[this.config?.entity] as HassEntity | undefined;
    if (!stateObj) return;
    const ampliState = this.config.ampli_entity
      ? (this.hass.states[this.config.ampli_entity] as HassEntity | undefined)
      : undefined;
    const soundOut = (stateObj.attributes as any)?.sound_output;
    if (
      this.config.ampli_entity &&
      ampliState &&
      (soundOut === "external_arc" || soundOut === "external_optical")
    ) {
      const lvl = (ampliState.attributes as any)?.volume_level;
      const nextVol = typeof lvl === "number" ? Math.round(lvl * 100) : this.volume_value;
      if (nextVol !== this.volume_value) this.volume_value = nextVol;
      if (this.output_entity !== this.config.ampli_entity)
        this.output_entity = this.config.ampli_entity;
    } else {
      const lvl = (stateObj.attributes as any)?.volume_level;
      const nextVol = typeof lvl === "number" ? Math.round(lvl * 100) : 0;
      if (nextVol !== this.volume_value) this.volume_value = nextVol;
      if (this.output_entity !== this.config.entity) this.output_entity = this.config.entity;
    }
    const newSoundOutput = (stateObj.attributes as any)?.sound_output ?? "";
    if (newSoundOutput !== this.soundOutput) this.soundOutput = newSoundOutput;
  }

  protected willUpdate(changedProps: Map<string, unknown>) {
    super.willUpdate(changedProps);
    if (changedProps.has("hass") || changedProps.has("config")) this._syncVolumeState();
  }

  protected updated(changedProps: Map<string, unknown>) {
    super.updated(changedProps);
    // willUpdate mutations are synchronous; updated is safe place for side-effects if needed
  }

  private _homePointerDown(e: PointerEvent) {
    try {
      (e as any).preventDefault();
    } catch {}
    try {
      (e.currentTarget as HTMLElement).setPointerCapture((e as PointerEvent).pointerId);
    } catch {}
    this.homeIsLongPress = false;
    clearTimeout(this.homeLongPressTimer);
    const delay = (() => {
      const v = (this.config as LgRemoteConfig)?.repeat?.home_long_press ?? 1000;
      const n = Number(v);
      return isNaN(n) ? 1000 : Math.max(300, Math.min(3000, n));
    })();
    this.homeLongPressTimer = setTimeout(() => {
      this.homeIsLongPress = true;
      this._button("MENU");
    }, delay);
  }
  private _homePointerUp(e: PointerEvent) {
    try {
      (e as any).preventDefault();
    } catch {}
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture((e as PointerEvent).pointerId);
    } catch {}
    clearTimeout(this.homeLongPressTimer);
    if (!this.homeIsLongPress) this._button("HOME");
  }
  private _homePointerCancel(e: PointerEvent) {
    clearTimeout(this.homeLongPressTimer);
    this.homeIsLongPress = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture((e as PointerEvent).pointerId);
    } catch {}
  }
  _homeButtonDown(event: MouseEvent | TouchEvent) {
    this._homePointerDown(event as unknown as PointerEvent);
  }
  _homeButtonUp(event: MouseEvent | TouchEvent) {
    this._homePointerUp(event as unknown as PointerEvent);
  }

  private _okPointerDown(e: PointerEvent) {
    try {
      (e as any).preventDefault();
    } catch {}
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
    this.okIsLongPress = false;
    this.okPointerCancelled = false;
    this.okPointerDownAt = Date.now();
    clearTimeout(this.okLongPressTimer);
    this.okLongPressTimer = setTimeout(() => {
      this.okIsLongPress = true;
    }, this._okLongPressDelay);
  }
  private _okPointerUp(e: PointerEvent) {
    try {
      (e as any).preventDefault();
    } catch {}
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    clearTimeout(this.okLongPressTimer);
    const wasLongPress = this.okIsLongPress;
    const wasCancelled = this.okPointerCancelled;
    const holdMs = this.okPointerDownAt ? Date.now() - this.okPointerDownAt : 0;
    this.okIsLongPress = false;
    this.okPointerCancelled = false;
    this.okPointerDownAt = 0;
    this.okIgnoreClickUntil = Date.now() + 600;
    if (wasCancelled) return;
    if (wasLongPress) this._enterLongPress(holdMs);
    else this._button("ENTER");
  }
  private _okPointerCancel(e: PointerEvent) {
    clearTimeout(this.okLongPressTimer);
    this.okPointerCancelled = true;
    this.okPointerDownAt = 0;
    this.okIgnoreClickUntil = Date.now() + 600;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  }
  private _okClick(e: Event) {
    if (Date.now() < this.okIgnoreClickUntil) {
      try {
        e.preventDefault();
        e.stopPropagation();
      } catch {}
      return;
    }
    this._button("ENTER");
  }
  private _enterLongPress(holdMs: number) {
    this._debugLog(`OK long press (${holdMs}ms) -> ENTER_LONG_PRESS`);
    this.callServiceFromConfig(
      "ENTER_LONG_PRESS",
      "webostv.button",
      {
        entity_id: this.config.entity,
        button: "MENU",
      },
      holdMs,
    );
  }

  private get _okLongPressDelay(): number {
    const v = this.config?.repeat?.ok_long_press ?? 1000;
    const n = Number(v);
    return isNaN(n) ? 1000 : Math.max(300, Math.min(3000, n));
  }

  private get _keyLongPressDelay(): number {
    const v = this.config?.repeat?.key_long_press ?? 600;
    const n = Number(v);
    return isNaN(n) ? 600 : Math.max(200, Math.min(3000, n));
  }

  private _onLongPressPointerDown(e: PointerEvent) {
    const button = (e.target as Element)?.closest?.(
      "button[data-long-press-key]",
    ) as HTMLElement | null;
    if (!button) return;
    const key = button.dataset.longPressKey;
    if (!key || !this._hasLongPress(key)) return;
    this.keyLongPressStartedAt = Date.now();
    this.keyLongPressSuppressedKey = null;
    this.keyLongPressSuppressUntil = 0;
    clearTimeout(this.keyLongPressTimer);
    this.keyLongPressTimer = setTimeout(() => {
      const holdMs = Date.now() - this.keyLongPressStartedAt;
      this.keyLongPressSuppressedKey = key;
      this.keyLongPressSuppressUntil = Date.now() + 600;
      this._fireLongPress(key, holdMs);
    }, this._keyLongPressDelay);
  }

  private _onLongPressPointerUp(_e: PointerEvent) {
    clearTimeout(this.keyLongPressTimer);
    if (this.keyLongPressSuppressedKey) {
      this.keyLongPressSuppressUntil = Date.now() + 600;
    }
    this.keyLongPressStartedAt = 0;
  }

  private _onLongPressPointerCancel(_e: PointerEvent) {
    clearTimeout(this.keyLongPressTimer);
    if (this.keyLongPressSuppressedKey) {
      this.keyLongPressSuppressUntil = Date.now() + 600;
    }
    this.keyLongPressStartedAt = 0;
  }

  private _onLongPressClickCapture = (e: Event) => {
    if (Date.now() >= this.keyLongPressSuppressUntil) {
      this.keyLongPressSuppressedKey = null;
      return;
    }
    const button = (e.target as Element)?.closest?.(
      "button[data-long-press-key]",
    ) as HTMLElement | null;
    if (!button || button.dataset.longPressKey !== this.keyLongPressSuppressedKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.keyLongPressSuppressedKey = null;
  };

  private _hasLongPress(key: string): boolean {
    const cfg = this.config?.keys?.[`${key}_LONG_PRESS`];
    return typeof cfg?.service === "string" && cfg.service.includes(".");
  }

  private _fireLongPress(key: string, holdMs: number) {
    this._debugLog(`long press ${key} (${holdMs}ms) -> ${key}_LONG_PRESS`);
    this.callServiceFromConfig(
      `${key}_LONG_PRESS`,
      "webostv.button",
      {
        entity_id: this.config.entity,
        button: key,
      },
      holdMs,
    );
  }

  private get _repeatDelay(): number {
    const v = this.config?.repeat?.delay ?? this.config?.hold_delay ?? 400;
    const n = Number(v);
    return isNaN(n) ? 400 : Math.max(100, Math.min(1000, n));
  }

  private get _repeatInterval(): number {
    const v = this.config?.repeat?.interval ?? this.config?.hold_interval ?? 150;
    const n = Number(v);
    return isNaN(n) ? 150 : Math.max(50, Math.min(500, n));
  }

  private get _debugEnabled(): boolean {
    return !!(
      this.config?.debug ||
      this.config?.repeat?.debug ||
      (typeof window !== "undefined" && window.location.search.includes("lg_debug"))
    );
  }

  private _debugLog(...args: any[]) {
    if (this._debugEnabled) {
      console.log(`[lg-remote:${this.config?.entity ?? "unknown"}]`, ...args);
    }
  }

  private get _volumeDelay(): number {
    const v =
      this.config?.repeat?.volume_delay ??
      this.config?.repeat?.delay ??
      this.config?.hold_delay ??
      400;
    const n = Number(v);
    return isNaN(n) ? 400 : Math.max(100, Math.min(1000, n));
  }

  private get _volumeInterval(): number {
    // if user configured generic repeat interval or volume-specific, use it (respects debug config)
    const configured =
      this.config?.repeat?.volume_interval ??
      this.config?.repeat?.interval ??
      this.config?.hold_interval;
    if (configured !== undefined && configured !== null && `${configured}` !== "") {
      const n = Number(configured);
      return isNaN(n) ? 150 : Math.max(50, Math.min(500, n));
    }
    // fallback to original ampli logic (250 for ampli, 150 for TV - slightly slower than old 100 to avoid flooding)
    const isAmpli =
      this.output_entity &&
      this.config?.ampli_entity &&
      this.output_entity === this.config.ampli_entity;
    return isAmpli ? 250 : 150;
  }

  private _onDirectionPointerDown(direction: string, e: PointerEvent) {
    this._directionCtrl.onPointerDown(direction, e);
  }
  private _onDirectionPointerUp(e: PointerEvent) {
    this._directionCtrl.onPointerUp(e);
  }
  private _onDirectionPointerCancel(e: PointerEvent) {
    this._directionCtrl.onPointerCancel(e);
  }
  private _onDirectionClick(direction: string, e: Event) {
    this._directionCtrl.onClick(direction, e);
  }

  private _updateVolume(service: string) {
    if (!Number.isFinite(this.volume_value)) {
      this._debugLog(`volume skip - volume_value NaN`);
      return;
    }
    this._debugLog(`volume fire ${service} entity=${this.output_entity} vol=${this.volume_value}`);
    this.callServiceFromConfig(service.toUpperCase(), `media_player.${service}`, {
      entity_id: this.output_entity,
    });
    this._show_vol_text = true;
    this.requestUpdate();
    clearTimeout(this.valueDisplayTimeout);
    this.valueDisplayTimeout = setTimeout(() => {
      this._show_vol_text = false;
      this.requestUpdate();
    }, 800);
  }

  private _onVolumePointerDown(service: string, e: PointerEvent) {
    if (!Number.isFinite(this.volume_value)) return;
    this._show_vol_text = true;
    this.requestUpdate();
    this._volumeCtrl.onPointerDown(service, e);
  }
  private _onVolumePointerUp(e: PointerEvent) {
    const wasRepeating = this._volumeCtrl.repeating;
    this._volumeCtrl.onPointerUp(e);
    if (wasRepeating) {
      clearTimeout(this.valueDisplayTimeout);
      this.valueDisplayTimeout = setTimeout(() => {
        this._show_vol_text = false;
        this.requestUpdate();
      }, 800);
    }
  }
  private _onVolumePointerCancel(e: PointerEvent) {
    this._volumeCtrl.onPointerCancel(e);
    clearTimeout(this.valueDisplayTimeout);
    this.valueDisplayTimeout = setTimeout(() => {
      this._show_vol_text = false;
      this.requestUpdate();
    }, 800);
  }
  private _onVolumeClick(service: string, e: Event) {
    if (!Number.isFinite(this.volume_value)) return;
    this._volumeCtrl.onClick(service, e);
  }

  connectedCallback() {
    super.connectedCallback();
    // re-create controllers if they were destroyed on disconnect
    if (!this._directionCtrl) {
      this._directionCtrl = new HoldRepeatController(
        () => this._repeatDelay,
        () => this._repeatInterval,
        (k) => this._button(k),
        (...a) => this._debugLog(...a),
      );
    }
    if (!this._volumeCtrl) {
      this._volumeCtrl = new HoldRepeatController(
        () => this._volumeDelay,
        () => this._volumeInterval,
        (k) => this._updateVolume(k),
        (...a) => this._debugLog(...a),
      );
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._directionCtrl?.destroy();
    this._volumeCtrl?.destroy();
    clearTimeout(this.homeLongPressTimer);
    clearTimeout(this.okLongPressTimer);
    clearTimeout(this.keyLongPressTimer);
    clearTimeout(this.valueDisplayTimeout);
    this.homeLongPressTimer = undefined;
    this.okLongPressTimer = undefined;
    this.keyLongPressTimer = undefined;
    this.valueDisplayTimeout = undefined;
  }

  _select_source(source) {
    this.callServiceFromConfig(`SOURCE_${source}`, "media_player.select_source", {
      entity_id: this.config.entity,
      source: source,
    });
  }

  _select_sound_output(sound_output) {
    this.callServiceFromConfig(`SOUND_${sound_output}`, "webostv.select_sound_output", {
      entity_id: this.config.entity,
      sound_output: sound_output,
    });
    this._show_sound_output = false;
  }

  setConfig(config) {
    if (!config?.entity || typeof config.entity !== "string") {
      throw new Error("Invalid configuration: missing entity");
    }
    if (!config.entity.startsWith("media_player.")) {
      console.warn(`[lg-remote:${config.entity}] entity does not look like a media_player`);
    }
    this.config = {
      ...config,
      ...(config.dimensions ? { dimensions: { ...config.dimensions } } : {}),
      ...(config.colors ? { colors: { ...config.colors } } : {}),
      ...(config.repeat ? { repeat: { ...config.repeat } } : {}),
      ...(config.keys ? { keys: { ...config.keys } } : {}),
    };
    if (this.config?.debug || this.config?.repeat?.debug) {
      console.log(
        `[lg-remote:${this.config.entity}] debug enabled`,
        this.config.repeat ?? this.config,
      );
    }
  }

  getCardSize() {
    return 4;
  }

  async callServiceFromConfig(
    key: string,
    service: string,
    serviceData: Record<string, any>,
    substitution?: unknown,
  ): Promise<boolean> {
    let serviceToUse = service;
    let serviceDataToUse = serviceData;
    if (this.config.keys && Object.prototype.hasOwnProperty.call(this.config.keys, key)) {
      const keyConfig = this.config.keys[key];
      if (typeof keyConfig?.service === "string" && keyConfig.service.includes(".")) {
        serviceToUse = keyConfig["service"];
        serviceDataToUse = keyConfig["data"] ?? serviceData;
        if (substitution !== undefined && keyConfig["data"]) {
          serviceDataToUse = substituteValue(keyConfig["data"], substitution);
        }
      } else {
        console.warn(
          `[lg-remote:${this.config?.entity}] invalid keys[${key}].service:`,
          keyConfig?.service,
        );
      }
    }
    if (this._debugEnabled) {
      console.log(
        `[lg-remote:${this.config?.entity}] callService key=${key} service=${serviceToUse}`,
        serviceDataToUse,
      );
    }
    const dot = serviceToUse.indexOf(".");
    if (dot === -1) {
      console.warn(`[lg-remote:${this.config?.entity}] invalid service string:`, serviceToUse);
      return false;
    }
    const domain = serviceToUse.slice(0, dot);
    const svc = serviceToUse.slice(dot + 1);
    if (!domain || !svc) {
      console.warn(
        `[lg-remote:${this.config?.entity}] invalid service domain/service:`,
        serviceToUse,
      );
      return false;
    }
    try {
      await this.hass.callService(domain, svc, serviceDataToUse);
      return true;
    } catch (err) {
      console.warn(`[lg-remote:${this.config?.entity}] callService failed:`, err);
      return false;
    }
  }

  static getIcon(iconName: string) {
    return iconName in LgRemoteControl.iconMapping
      ? LgRemoteControl.iconMapping[iconName as keyof typeof LgRemoteControl.iconMapping]
      : html`<ha-icon style="height: 70%; width: 70%;" icon="${iconName}" />`;
  }

  static get styles() {
    return remoteStyles;
  }
}

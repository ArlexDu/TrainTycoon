"use strict";
var ZaohuaSDK = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // zaohua-platform-sdk/src/index.ts
  var index_exports = {};
  __export(index_exports, {
    CAPABILITIES: () => CAPABILITIES,
    CONTRACT_VERSION: () => CONTRACT_VERSION,
    OFFLINE_PROTOCOL: () => OFFLINE_PROTOCOL,
    REQUIRED_CAPABILITIES: () => REQUIRED_CAPABILITIES,
    fps: () => fps,
    game: () => game,
    initialize: () => initialize,
    lifecycle: () => lifecycle,
    rooms: () => rooms,
    storage: () => storage,
    studio: () => studio,
    user: () => user,
    whenGameApiReady: () => whenGameApiReady
  });

  // zaohua-platform-sdk/src/contracts.ts
  var CAPABILITIES = [
    "game.loading",
    "game.lifecycle",
    "user.current",
    "storage",
    "studio.logging",
    "game.multiplayer"
  ];
  var REQUIRED_CAPABILITIES = [];
  var OFFLINE_PROTOCOL = "zaohua-offline-v2";
  var CONTRACT_VERSION = 3;
  var ROOM_OCCUPANCY_CODES = [
    "ROOM_ALREADY_EXISTS",
    "ROOM_CREATING"
  ];
  var OCCUPANCY_CODE_SET = new Set(ROOM_OCCUPANCY_CODES);
  var MAX_ROOM_BINARY_BYTES = 1024 * 1024;

  // zaohua-platform-sdk/src/dev-stub.ts
  var HOST_REQUIRED = "PlatformClient.rooms is unavailable: multiplayer needs a host runtime (published bundle or builder preview)";
  var STATE_SYNC_HOST_REQUIRED = "\u8054\u673A\u9700\u8981\u901A\u8FC7 Game Builder \u9884\u89C8\u6216\u5E73\u53F0\u5BBF\u4E3B\u8FD0\u884C";
  function createHostlessStateSync() {
    class OnlineRoomSession {
      constructor(_options = {}) {
        __publicField(this, "roomId", "");
        __publicField(this, "isHost", false);
      }
      async createRoom() {
        throw new Error(STATE_SYNC_HOST_REQUIRED);
      }
      async joinRoom() {
        throw new Error(STATE_SYNC_HOST_REQUIRED);
      }
      async connect() {
        throw new Error(STATE_SYNC_HOST_REQUIRED);
      }
      async restoreCurrentRoom() {
        throw new Error(STATE_SYNC_HOST_REQUIRED);
      }
      async listRooms() {
        throw new Error(STATE_SYNC_HOST_REQUIRED);
      }
      async peekCurrentRoom() {
        throw new Error(STATE_SYNC_HOST_REQUIRED);
      }
      startGame() {
        throw new Error(STATE_SYNC_HOST_REQUIRED);
      }
      sendAction() {
        throw new Error(STATE_SYNC_HOST_REQUIRED);
      }
      subscribeEvents() {
        return () => {
        };
      }
      setEvents() {
        return () => {
        };
      }
      getSeatDisplayName(_index, fallback = "\u7B49\u5F85\u52A0\u5165...") {
        return fallback;
      }
      isRoomOwner() {
        return false;
      }
      disconnect() {
      }
      getPlayerId() {
        return "";
      }
    }
    class PlatformStateSyncClient extends OnlineRoomSession {
    }
    class OccupiedSeatError extends Error {
      constructor(message, seat) {
        var _a;
        super(message);
        __publicField(this, "roomId");
        __publicField(this, "code");
        __publicField(this, "gameStatus");
        this.name = "OccupiedSeatError";
        this.roomId = seat.roomId;
        this.code = (_a = seat.code) != null ? _a : "ROOM_ALREADY_EXISTS";
        this.gameStatus = seat.gameStatus;
      }
    }
    return {
      OnlineRoomSession,
      PlatformStateSyncClient,
      OccupiedSeatError,
      createOnlineClient: () => new OnlineRoomSession(),
      createGameClient: () => new OnlineRoomSession(),
      occupiedSeatFromError: () => {
        throw new Error(STATE_SYNC_HOST_REQUIRED);
      },
      isOccupancyError: () => false
    };
  }
  var memoryStore = /* @__PURE__ */ new Map();
  function readStore(key) {
    var _a;
    try {
      if (typeof localStorage !== "undefined") {
        const item = localStorage.getItem(key);
        if (item !== null) return item;
      }
    } catch (e) {
    }
    return (_a = memoryStore.get(key)) != null ? _a : null;
  }
  function writeStore(key, value) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(key, value);
        return;
      }
    } catch (e) {
    }
    memoryStore.set(key, value);
  }
  var devStub = {
    __runtime: true,
    async initialize() {
    },
    game: {
      loading() {
      },
      loaded() {
      }
    },
    lifecycle: {
      register() {
        return () => {
        };
      }
    },
    user: {
      async getCurrent() {
        return { id: "anonymous", name: "Anonymous Player" };
      }
    },
    storage: {
      async get(key) {
        try {
          const item = readStore(`__vag_cloud_data_${key}`);
          if (item !== null) return JSON.parse(item);
        } catch (e) {
        }
        return null;
      },
      async set(key, value) {
        writeStore(`__vag_cloud_data_${key}`, JSON.stringify(value));
      }
    },
    rooms: {
      isAvailable: () => false,
      list: async () => {
        throw new Error(HOST_REQUIRED);
      },
      get: async () => {
        throw new Error(HOST_REQUIRED);
      },
      create: async () => {
        throw new Error(HOST_REQUIRED);
      },
      join: async () => {
        throw new Error(HOST_REQUIRED);
      },
      leave: async () => {
        throw new Error(HOST_REQUIRED);
      },
      destroy: async () => {
        throw new Error(HOST_REQUIRED);
      },
      connect: async () => {
        throw new Error(HOST_REQUIRED);
      },
      handleErrors() {
      },
      hostShowsPlatformErrors: () => false
    },
    stateSync: createHostlessStateSync(),
    studio: {
      log(level, message, detail) {
        console[level](message, detail);
      }
    },
    fps: {
      start() {
      },
      stop() {
      },
      getStats() {
        return null;
      }
    },
    async whenGameApiReady() {
    }
  };

  // zaohua-platform-sdk/src/index.ts
  function sdk() {
    const live = typeof window === "undefined" ? void 0 : window.PlatformClient;
    return (live == null ? void 0 : live.__runtime) ? live : devStub;
  }
  var initialize = (options) => sdk().initialize(options);
  var game = {
    loading: (detail) => sdk().game.loading(detail),
    loaded: () => sdk().game.loaded()
  };
  var lifecycle = {
    register: (adapter) => sdk().lifecycle.register(adapter)
  };
  var user = {
    getCurrent: () => sdk().user.getCurrent()
  };
  var storage = {
    get: (key) => sdk().storage.get(key),
    set: (key, value) => sdk().storage.set(key, value)
  };
  var rooms = {
    isAvailable: () => sdk().rooms.isAvailable(),
    list: (options) => sdk().rooms.list(options),
    get: (roomId) => sdk().rooms.get(roomId),
    create: (options) => sdk().rooms.create(options),
    join: (roomId, options) => sdk().rooms.join(roomId, options),
    leave: (roomId) => sdk().rooms.leave(roomId),
    destroy: (roomId) => sdk().rooms.destroy(roomId),
    connect: (roomId, options) => sdk().rooms.connect(roomId, options),
    handleErrors: (codes) => sdk().rooms.handleErrors(codes),
    hostShowsPlatformErrors: () => sdk().rooms.hostShowsPlatformErrors()
  };
  var studio = {
    log: (level, message, detail) => sdk().studio.log(level, message, detail)
  };
  var fps = {
    start: (options) => sdk().fps.start(options),
    stop: () => sdk().fps.stop(),
    getStats: () => sdk().fps.getStats()
  };
  var whenGameApiReady = () => sdk().whenGameApiReady();
  return __toCommonJS(index_exports);
})();

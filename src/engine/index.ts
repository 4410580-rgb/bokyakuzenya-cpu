// engine の入口。defs を読み込んで登録してから使う
import "./defs/common.ts";
import "./defs/chars.ts";
import "./defs/fates.ts";
import "./defs/guard.ts";
import "./defs/fighter.ts";
import "./defs/wisdom.ts";
import "./defs/star.ts";
import "./defs/bless.ts";
import "./defs/keyorders.ts";
import "./defs/fates2.ts";

export * from "./types.ts";
export * from "./core.ts";
export * from "./registry.ts";

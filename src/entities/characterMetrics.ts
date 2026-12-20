export const CHARACTER_SCALE = 0.75;

export const RAW_SHERU_HEIGHT_M = 1.885;
export const RAW_INSPECTOR_HEIGHT_M = 1.837;

export const PLAYER_STANDING_HEIGHT_M = Math.round(RAW_SHERU_HEIGHT_M * CHARACTER_SCALE * 100) / 100; // 1.41m
export const PLAYER_SLIDE_HEIGHT_M = 0.62;
export const PLAYER_HALF_WIDTH_M = 0.31;
export const PLAYER_HALF_DEPTH_M = 0.26;

export const PLAYER_STANDING_CENTER_Y = PLAYER_STANDING_HEIGHT_M * 0.5;
export const PLAYER_SLIDE_CENTER_Y = PLAYER_SLIDE_HEIGHT_M * 0.5;

// Dual-collider collectible trigger proportions: wider horizontal reach, forward lead along -Z,
// and squeeze-state vertical compaction during rolls/slides.
export const PLAYER_PICKUP_TRIGGER_RADIUS_M = 0.47;
export const PLAYER_PICKUP_TRIGGER_FORWARD_OFFSET_Z = -0.16;
export const PLAYER_PICKUP_TRIGGER_HEIGHT_STANDING_M = 1.57;
export const PLAYER_PICKUP_TRIGGER_CENTER_Y_STANDING = 0.86;
export const PLAYER_PICKUP_TRIGGER_HEIGHT_SLIDE_M = 0.63;
export const PLAYER_PICKUP_TRIGGER_CENTER_Y_SLIDE = 0.63;
export const PLAYER_PICKUP_CENTER_Y = PLAYER_PICKUP_TRIGGER_CENTER_Y_STANDING;

export const PLAYER_HOVERBOARD_OFFSET_Y = 0.13;
export const HOVERBOARD_SCALE = 0.78;
export const PLAYER_SHADOW_SIZE_M = 1.05;
export const INSPECTOR_SHADOW_RADIUS_M = 0.52;

export const DIZZY_STARS_HEIGHT_Y = 1.56;
export const STUMBLE_BURST_HEIGHT_Y = 0.85;
export const CRASH_BURST_HEIGHT_Y = 0.78;

export interface PlayerCollisionBox {
  halfWidth: number;
  halfDepth: number;
  height: number;
  centerY: number;
}

export interface PlayerPickupTrigger {
  radius: number;
  height: number;
  centerY: number;
  bottomY: number;
  topY: number;
  forwardOffsetZ: number;
}

export function getPlayerCollisionBox(isSliding: boolean): PlayerCollisionBox {
  const height = isSliding ? PLAYER_SLIDE_HEIGHT_M : PLAYER_STANDING_HEIGHT_M;
  return {
    halfWidth: PLAYER_HALF_WIDTH_M,
    halfDepth: PLAYER_HALF_DEPTH_M,
    height,
    centerY: isSliding ? PLAYER_SLIDE_CENTER_Y : PLAYER_STANDING_CENTER_Y,
  };
}

export function getPlayerPickupTrigger(isSliding: boolean): PlayerPickupTrigger {
  const height = isSliding ? PLAYER_PICKUP_TRIGGER_HEIGHT_SLIDE_M : PLAYER_PICKUP_TRIGGER_HEIGHT_STANDING_M;
  const centerY = isSliding ? PLAYER_PICKUP_TRIGGER_CENTER_Y_SLIDE : PLAYER_PICKUP_TRIGGER_CENTER_Y_STANDING;
  return {
    radius: PLAYER_PICKUP_TRIGGER_RADIUS_M,
    height,
    centerY,
    bottomY: centerY - height * 0.5,
    topY: centerY + height * 0.5,
    forwardOffsetZ: PLAYER_PICKUP_TRIGGER_FORWARD_OFFSET_Z,
  };
}

export function intersectsPlayerPickupTrigger(
  playerX: number,
  playerY: number,
  isSliding: boolean,
  itemX: number,
  itemY: number,
  itemZ: number,
  itemRadius = 0.34,
  itemHalfHeight = 0.28,
): boolean {
  const trigger = getPlayerPickupTrigger(isSliding);
  const dx = itemX - playerX;
  const dz = itemZ - trigger.forwardOffsetZ;
  const maxHoriz = trigger.radius + itemRadius;
  if (dx * dx + dz * dz > maxHoriz * maxHoriz) {
    return false;
  }
  const triggerBottom = playerY + trigger.bottomY;
  const triggerTop = playerY + trigger.topY;
  return itemY + itemHalfHeight >= triggerBottom && itemY - itemHalfHeight <= triggerTop;
}

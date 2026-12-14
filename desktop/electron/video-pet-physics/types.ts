// Adapted from dsh-pet v0.4.13, Copyright (c) 2026 PC2005-cloud, MIT.
// See DSH-PET-LICENSE.txt and VIDEO-PET-THIRD-PARTY.md.
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface PhysicsParams {
  /** 重力加速度（px/s²）：越大落得越快；0 = 无重力（合法，均匀直线飞行） */
  gravity: number
  /** 碰壁反弹恢复系数 0~1（1 = 完全弹性，0 = 撞上即停；墙与地共用） */
  restitution: number
  /** 接触面切向摩擦（/s）：撞墙、落地、撞顶后沿接触面方向的速度衰减率，0 = 四面都像冰面 */
  groundFriction: number
  /** 顶部是否反弹：false = 顶部无边界，抛掷可飞出屏幕顶部（重力仍会拉回落） */
  ceilingBounce: boolean
  /** 总力度（拖拽与抛掷的输出增益）：弹簧 K/C、甩抛初速与软上限整体 ×p（1.0 = 现状，必须 > 0） */
  throwPower: number
  /** 多宠物互相碰撞开关：true（默认）= 飞行中的宠物撞到其它宠物时按动量守恒弹开；false = 互相穿过 */
  petCollision: boolean
  /** 倾斜控制重力：true（默认）= 手机倾斜方向代替固定向下的重力方向（大小仍由 gravity 决定，竖直时取满值；
   *  gravity 为 0 时倾斜没有可用的量，等同关闭）；false = 重力恒竖直向下。
   *  仅浏览器半侧生效，且传感器只在安全上下文（HTTPS / localhost）可用；缺键按 true。 */
  tiltGravity?: boolean
  /** 摇一摇抛出：true（默认）= 摇一摇沿甩动方向把宠物甩出去（力度 = 基准 × throwPower），与重力大小无关，
   *  所以 gravity 为 0 时也能用；false = 不读加速度计。同样只在安全上下文可用。缺键按 true。 */
  shakeThrow?: boolean
  /** 碰撞触觉反馈：true（默认）时撞墙 / 落地 / 撞顶与宠物互撞各震一下。
   *  仅浏览器半侧生效，且要求环境有 Vibration API——iOS 与桌面端没有，静默跳过。
   *  缺省按 true；旧配置里没有这个键也算开。 */
  hapticEnabled?: boolean
  /** 撞击动画开关：true（默认）时撞击会随机播一段 `animations.impacts` 里的动画；false = 不播。
   *  缺键按 true；池子为空时无论开关都不播。两端都读这一条（桌面端在窗口配置里取）。 */
  impactAnimEnabled?: boolean
  /** 拖拽跟手方式：true（默认）= 过阻尼弹簧追指针，追的过程就是那点跟手延迟；
   *  false = 刚性实时跟随，每帧直接把盒子贴到指针目标。
   *  只改跟随，不改甩出初速（初速取指针轨迹）与 throwPower 的抛掷增益。缺键按 true。 */
  dragSpring?: boolean
  /** 飞行倾斜：true（默认）= 甩出后身体随速度方向倾斜，落地或静止后回正；false = 身体始终直立。
   *  只改姿态，不改飞行轨迹与位置。两端都读这一条（桌面端按窗口配置）。缺键按 true。 */
  flightTilt?: boolean
}

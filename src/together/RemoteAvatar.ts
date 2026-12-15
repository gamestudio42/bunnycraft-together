import * as THREE from 'three';

import { wrapAngle } from '../core/math.ts';
import type { Pose } from '../net/session.ts';
import { PlayerModel } from '../render/PlayerModel.ts';
import type { BlockAtlas } from '../render/atlas.ts';

const SHIRT = 0xf48fb1;
const SHIRT_DARK = 0xc45b8a;

/** The other player: a blocky person with a pink shirt and a name. */
export class RemoteAvatar {
  private readonly model: PlayerModel;
  private readonly current: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, moving: false };
  private target: Pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, moving: false };
  private seen = false;

  constructor(scene: THREE.Scene, atlas: BlockAtlas) {
    this.model = new PlayerModel(atlas);
    this.model.recolorShirt(SHIRT, SHIRT_DARK);
    this.model.root.add(nameTag('Amigo'));
    this.model.setVisible(false);
    scene.add(this.model.root);
  }

  refreshHammer(): void {
    this.model.refreshHammer();
  }

  show(pose: Pose): void {
    this.target = pose;
    if (!this.seen) {
      this.seen = true;
      this.current.x = pose.x;
      this.current.y = pose.y;
      this.current.z = pose.z;
      this.current.yaw = pose.yaw;
      this.current.pitch = pose.pitch;
      this.model.setVisible(true);
    }
  }

  hide(): void {
    this.seen = false;
    this.model.setVisible(false);
  }

  tick(dt: number): void {
    if (!this.seen) return;
    const blend = 1 - Math.exp(-dt * 10);
    this.current.x += (this.target.x - this.current.x) * blend;
    this.current.y += (this.target.y - this.current.y) * blend;
    this.current.z += (this.target.z - this.current.z) * blend;
    this.current.yaw = wrapAngle(this.current.yaw + wrapAngle(this.target.yaw - this.current.yaw) * blend);
    this.current.pitch += (this.target.pitch - this.current.pitch) * blend;
    this.current.moving = this.target.moving;
    this.model.update(dt, {
      x: this.current.x,
      y: this.current.y,
      z: this.current.z,
      yaw: this.current.yaw,
      moving: this.current.moving,
      speed: this.current.moving ? 4 : 0,
      swing: 0,
      swingDuration: 0.24,
      reducedMotion: false,
    });
  }
}

function nameTag(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = 'rgba(24, 40, 56, 0.78)';
    context.fillRect(16, 8, 224, 48);
    context.fillStyle = '#fffaf3';
    context.font = 'bold 28px sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 128, 32);
  }
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
  sprite.position.y = 2.15;
  sprite.scale.set(1.5, 0.38, 1);
  return sprite;
}

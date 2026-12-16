declare module 'phaser/src/physics/arcade/World.js' {
  import type Phaser from 'phaser';
  const World: new (
    scene: { sys: { scale: { width: number; height: number } } },
    config: Phaser.Types.Physics.Arcade.ArcadeWorldConfig,
  ) => Phaser.Physics.Arcade.World;
  export default World;
}

declare module 'phaser/src/physics/arcade/Body.js' {
  import type Phaser from 'phaser';
  const Body: typeof Phaser.Physics.Arcade.Body;
  export default Body;
}

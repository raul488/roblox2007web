/* api2007.js - the scripting API Roblox 0.3.368 actually exposes.
 *
 * Mined from Roblox.exe, not from later API dumps:
 *  - instance members: the reflection static initializers at
 *    0x76fc00-0x7760f6 (each pushes the member name and calls its
 *    Prop/Func/Event descriptor constructor; grouped per class by the
 *    descriptor template it calls);
 *  - value types: the strcmp chains in the Lua __index functions
 *    (Vector3 0x5bce80, Color3 0x5bc7b0, BrickColor 0x5bd420,
 *    CFrame 0x5be280) and the static tables at 0x7b9240-0x7b9500;
 *  - globals: ScriptContext init (decomp ~294150).
 * Lookup is case-sensitive (exact string compares in the exe), so later
 * spellings such as FindFirstChild/GetChildren/Destroy/NumPlayers are not
 * members.  Unknown classes fall back to Instance.
 */
(function(){
'use strict';
const C={
  Instance:{base:null, m:'archivable findFirstChild clone children className Name Parent remove ChildAdded ChildRemoved DescendentRemoving Changed'},
  ServiceProvider:{base:'Instance', m:'service'},
  DataModel:{base:'ServiceProvider', m:'get load save httpGet httpPost clearContent close SetMessage ClearMessage SetMessageBrickCount Close'},
  PVInstance:{base:'Instance', m:'CoordinateFrame ControllerFlagShown Controller'},
  Model:{base:'PVInstance', m:'ModelInPrimary PrimaryPart breakJoints makeJoints move'},
  Workspace:{base:'Model', m:'insertContent makeJoints breakJoints ZoomToExtents CurrentCamera'},
  Part:{base:'PVInstance', m:'CFrame Position Velocity RotVelocity breakJoints makeJoints getMass shape Shape Color BrickColor Transparency Reflectance Locked Anchored CanCollide CastsShadows Cullable Size size formFactor FormFactor Elasticity Friction Touched DraggingV1 '+
    'TopSurface TopSurfaceInput TopParamA TopParamB BottomSurface BottomSurfaceInput BottomParamA BottomParamB LeftSurface LeftSurfaceInput LeftParamA LeftParamB '+
    'RightSurface RightSurfaceInput RightParamA RightParamB FrontSurface FrontSurfaceInput FrontParamA FrontParamB BackSurface BackSurfaceInput BackParamA BackParamB'},
  SpawnLocation:{base:'Part', m:''},
  Seat:{base:'Part', m:''},
  Players:{base:'Instance', m:'numPlayers maxPlayers LocalPlayer GetPlayerByID Chat reportAbuse players createLocalPlayer setAbuseReportUrl playerFromCharacter PlayerAdded PlayerRemoving'},
  Player:{base:'Instance', m:'LoadCharacter RemoveCharacter SetAdminMode SetUnder13 SetSuperSafeChat Character CharacterAppearance userId AdminMode Under13 SuperSafeChat Chatted TeamColor Neutral'},
  Selection:{base:'Instance', m:'get set'},
  RunService:{base:'Instance', m:'Stepped Heartbeat run pause reset'},
  ScriptContext:{base:'Instance', m:'ScriptsDisabled'},
  Script:{base:'Instance', m:'Source Disabled'},
  LocalScript:{base:'Script', m:''},
  Team:{base:'Instance', m:'Score TeamColor AutoAssignable'},
  Teams:{base:'Instance', m:'rebalanceTeams'},
  FaceInstance:{base:'Instance', m:'Face'},
  Decal:{base:'FaceInstance', m:'Texture Specular Shiny'},
  Texture:{base:'Decal', m:'StudsPerTileU StudsPerTileV'},
  SpecialMesh:{base:'Instance', m:'MeshType Scale MeshId TextureId'},
  SoundService:{base:'Instance', m:'dopplerscale distancefactor rolloffscale'},
  Sound:{base:'Instance', m:'SoundId Volume PlayCount Looped IsPlaying IsPaused PlayOnRemove play pause stop'},
  Camera:{base:'Instance', m:'CameraType CoordinateFrame Focus CameraSubject'},
  Lighting:{base:'Instance', m:'LightingChanged TopAmbientV9 BottomAmbientV9 SpotLightV9 ClearColor TimeOfDay GetMinutesAfterMidnight SetMinutesAfterMidnight'},
  BackpackItem:{base:'Instance', m:'TextureId'},
  HopperBin:{base:'BackpackItem', m:'BinType Selected Deselected Command TextureName'},
  Tool:{base:'BackpackItem', m:'Grip GripPos GripForward GripUp GripRight ActivationState Enabled Equipped Unequipped Activated Deactivated'},
  CharacterAppearance:{base:'Instance', m:''},
  ShirtGraphic:{base:'CharacterAppearance', m:'Graphic'},
  Shirt:{base:'ShirtGraphic', m:'LeftSleeveColor RightSleeveColor TorsoColor'},
  Skin:{base:'CharacterAppearance', m:'SkinColor'},
  BodyColors:{base:'CharacterAppearance', m:'HeadColor LeftArmColor RightArmColor TorsoColor LeftLegColor RightLegColor'},
  Humanoid:{base:'Instance', m:'Torso LeftLeg RightLeg WalkX WalkZ WalkRotate Jump TargetPoint Health MaxHealth Died Running Climbing Jumping FreeFalling GettingUp FallingDown'},
  JointInstance:{base:'Instance', m:'Part0 Part1 C0 C1'},
  Snap:{base:'JointInstance', m:''}, Weld:{base:'JointInstance', m:''}, Glue:{base:'JointInstance', m:''},
  Rotate:{base:'JointInstance', m:''}, RotateP:{base:'JointInstance', m:''}, RotateV:{base:'JointInstance', m:''},
  Motor:{base:'JointInstance', m:'MaxVelocity DesiredAngle CurrentAngle'},
  Sky:{base:'Instance', m:'SkyboxUp SkyboxLf SkyboxRt SkyboxBk SkyboxFt SkyboxDn CelestialBodiesShown'},
  BodyMover:{base:'Instance', m:''},
  BodyGyro:{base:'BodyMover', m:'P D maxTorque cframe'},
  BodyPosition:{base:'BodyMover', m:'P D maxForce position lastForce'},
  BodyVelocity:{base:'BodyMover', m:'P maxForce velocity lastForce'},
  BodyForce:{base:'BodyMover', m:'force'},
  BodyThrust:{base:'BodyMover', m:'force location'},
  RocketPropulsion:{base:'BodyMover', m:''},
  Message:{base:'Instance', m:'Text'},
  Hint:{base:'Message', m:''},
  IntValue:{base:'Instance', m:'Value Changed'}, NumberValue:{base:'Instance', m:'Value Changed'},
  StringValue:{base:'Instance', m:'Value Changed'}, BoolValue:{base:'Instance', m:'Value Changed'},
  Vector3Value:{base:'Instance', m:'Value Changed'}, CFrameValue:{base:'Instance', m:'Value Changed'},
  Color3Value:{base:'Instance', m:'Value Changed'}, BrickColorValue:{base:'Instance', m:'Value Changed'},
  ObjectValue:{base:'Instance', m:'Value Changed'},
  Explosion:{base:'Instance', m:'BlastRadius BlastPressure Position Hit'},
  Mouse:{base:'Instance', m:'Move Idle Button1Down Button2Down Button1Up Button2Up WheelForward WheelBackward KeyDown Hit Origin Target X Y ViewSizeX ViewSizeY Icon'},
};
/* service/display names the port's tree uses for the same classes */
const ALIAS={ Game:'DataModel', 'Run Service':'RunService', TrussPart:'Part' };

const cache=new Map();
function members(cls){
  cls=ALIAS[cls]||cls;
  let s=cache.get(cls);
  if (s) return s;
  s=new Set();
  for (let c=C[cls]? cls : 'Instance'; c; c=C[c].base)
    for (const m of C[c].m.split(' ')) if (m) s.add(m);
  cache.set(cls,s);
  return s;
}
function isA(cls,base){
  cls=ALIAS[cls]||cls;
  for (let c=C[cls]? cls : 'Instance'; c; c=C[c].base) if (c===base) return true;
  return false;
}

window.RBLXapi={
  classes:C, members, isA,
  hasMember:(cls,name)=>members(cls).has(name),
  /* value-type members (exact strcmp chains) */
  Vector3:new Set(['x','y','z','unit','magnitude','lerp']),
  CFrame:new Set(['p','x','y','z','lookVector','inverse','toWorldSpace','toObjectSpace',
    'pointToWorldSpace','pointToObjectSpace','vectorToWorldSpace','vectorToObjectSpace']),
  Color3:new Set(['r','g','b']),
  BrickColor:new Set(['number','Number','Color','r','g','b','name','Name']),
  Signal:new Set(['connect','wait','disconnect']),
  Connection:new Set(['disconnect','connected']),
  /* static constructor tables (0x7b9240..) */
  statics:{
    Instance:['new'],
    Vector3:['new'],
    Color3:['new'],
    BrickColor:['new','random','New','Random','White','Gray','DarkGray','Black','Red','Yellow','Green','Blue'],
    CFrame:['new','fromEulerAnglesXYZ','fromAxisAngle'],
  },
};
})();

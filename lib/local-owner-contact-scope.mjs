const LOCAL_SCOPE=/^[a-f0-9]{16}$/

/**
 * Resolve the narrowly scoped local owner-contact identity. The schema default
 * for ownerSpontaneousChatEnabled is not an authorization receipt: the caller
 * must prove that the existing setting was explicitly saved.
 */
export function resolveLocalOwnerContactScope({platformReady=false,config={},capabilities={},standaloneMemoryModelReady=false,explicitPermission=false,localSessionScope=''}={}){
  if(platformReady!==false||config?.masterEnabled!==true||config?.autonomousPlannerEnabled!==true||
    config?.lifeAgentMode!=='active'||config?.ownerSpontaneousChatEnabled!==true||explicitPermission!==true||
    capabilities?.autonomous!==true||capabilities?.persona!==true||capabilities?.bridge!==true||
    standaloneMemoryModelReady!==true)return ''
  const scope=String(localSessionScope||'')
  return LOCAL_SCOPE.test(scope)?scope:''
}

/** Existing local Session prerequisites. Explicit Life activation permits quiet
 * decisions only; the separate contact resolver remains the sending authority. */
export function resolveLocalLifeScope({platformReady=false,config={},capabilities={},standaloneMemoryModelReady=false,explicitLifePermission=false,localSessionScope=''}={}){
  if(platformReady!==false||config?.masterEnabled!==true||config?.autonomousPlannerEnabled!==true||
    config?.lifeAgentMode!=='active'||explicitLifePermission!==true||
    capabilities?.autonomous!==true||capabilities?.persona!==true||capabilities?.bridge!==true||
    standaloneMemoryModelReady!==true)return ''
  const scope=String(localSessionScope||'')
  return LOCAL_SCOPE.test(scope)?scope:''
}

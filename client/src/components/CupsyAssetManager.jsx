import React from 'react'
import CupsyLibrary from './library/CupsyLibrary'
import './mobileModals.css'
// Compatibility entry for existing tools; all remote presentation uses the shared library grid.
export default function CupsyAssetManager({open,...props}){return open?<CupsyLibrary {...props}/>:null}

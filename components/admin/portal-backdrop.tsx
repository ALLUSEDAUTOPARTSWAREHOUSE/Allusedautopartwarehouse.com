'use client'

import { useState } from 'react'

/** Decorative automotive artwork; motion stays separate from operational data. */
export function PortalBackdrop() {
  const [paused, setPaused] = useState(false)
  return <>
  <div className="portal-ambient" data-motion={paused ? 'paused' : 'running'} aria-hidden="true">
    <svg viewBox="0 0 960 620" fill="none" focusable="false" className="portal-technical-drawing">
      <g stroke="currentColor" strokeWidth="1.25">
        <circle cx="712" cy="215" r="122" />
        <circle cx="712" cy="215" r="94" />
        <circle cx="712" cy="215" r="64" />
        <circle cx="712" cy="215" r="17" />
        <path d="M712 57v46m0 224v46M554 215h46m224 0h46M600 103l33 33m158 158 33 33M600 327l33-33m158-158 33-33" />
        <path d="M636 139h152v152H636zM670 172h84v86h-84z" strokeDasharray="4 7" />
        <path d="M292 354h108l22-32h132l27 32h80l26 26v92l-26 26H319l-27-27z" />
        <path d="M318 380h316v91H318zM357 380v91m69-91v91m69-91v91m69-91v91" />
        <path d="M424 322v-36h125v36M447 286v-18h79v18M367 498v29h44v-29m153 0v29h44v-29" />
        <circle cx="281" cy="426" r="28" /><circle cx="281" cy="426" r="11" />
        <path d="M253 415h-45v22h45m455-23h71v24h-71m-21-38h21v52h-21" />
        <path d="M292 555h395m-395-13v26m395-26v26M191 354v144m-13-144h26m-26 144h26" strokeDasharray="3 6" />
        <path d="M500 110h59l43-43h75M744 355v53l67 67h72M168 223h195l50-50h128M793 115h93M806 128h80M824 141h62" />
      </g>
      <g fill="currentColor"><circle cx="500" cy="110" r="3" /><circle cx="168" cy="223" r="3" /><circle cx="883" cy="475" r="3" /><circle cx="541" cy="173" r="3" /></g>
    </svg>
  </div>
  <button type="button" className="portal-motion-control" aria-pressed={paused} onClick={() => setPaused(value => !value)}>{paused ? 'Resume background animation' : 'Pause background animation'}</button>
  </>
}

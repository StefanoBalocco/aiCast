export default function(d){let q,k;const r={REPEAT:{}},c=(a,c,e)=>{let z=a,y=c.split("/"),x=0,w,l=y.length,m=2&e;for(;x<l&&1!==z;){z="object"===typeof z&&null!==z&&void 0!==(w="function"===typeof z[y[x]]?z[y[x]](d,r):z[y[x]])&&w;x++;if(1&e&&(false===z||x==l&&m&&!b(z))){z=d;e=0;x=0}}return m?b(z):z},b=v=>!!v&&("object"!==typeof v||(Array.isArray(v)?0<v.length:0<Object.keys(v).length)),f=/[&<>"]/g,s={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"};return (`
		<h1 class="visually-hidden">aiCast control panel</h1>

		
		<div class="console-header">
			<div class="console-rail">
				<div class="status-strip">
					<div>
						<span aria-hidden="true"${((q=c(r,"status/lampClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class="lamp"`))}></span>
						<span${((q=c(r,"status/airStateClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class="air-state"`))}>${((q=c(r,"status/airStateText",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</span>
					</div>
					<div>
						<span class="listener-count">${((q=c(r,"status/listeners",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</span>
						<span class="seg-label">Listeners</span>
					</div>
					<div class="now-playing" aria-live="polite">
						<span class="seg-value">${((q=c(r,"status/bandName",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</span>
						<span class="seg-sep">—</span>
						<span class="seg-value">${((q=c(r,"status/title",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</span>
						<span class="seg-value">${((q=c(r,"status/index",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</span>
					</div>
					${c(r,"status/readyVisible",3)?`<div>
						<progress aria-label="Songs ready"${((q=c(r,"status/readyCount",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}${((q=c(r,"config/generation/lookahead",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` max="${q}"`:(true!==q?``:` max`))}></progress>
						<span class="seg-label">Ready</span>
					</div>`:``}
					${c(r,"status/generating",3)?`<div>
						<span class="seg-label">Rendering</span>
						<span class="spinner" aria-hidden="true"></span>
					</div>`:``}
					<div>
						<span class="seg-value">${((q=c(r,"status/totalPlays",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</span>
						<span class="seg-label">Played</span>
						<button class="pure-button" data-action="resetTotalPlays" aria-label="Reset songs played" title="Reset songs played">↻</button>
					</div>
					<div class="stream-url">
						<button type="button" class="pure-button listen" data-action="toggleListen">${((q=c(r,"listenText",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</button>
						<a${((q=c(r,"streamUrl",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` href="${q}"`:(true!==q?``:` href`))}${((q=c(r,"streamUrl",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` title="${q}"`:(true!==q?``:` title`))}>${((q=c(r,"streamUrl",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</a>
						<button class="pure-button copy-chip" data-action="copyStream">Copy</button>
					</div>
				</div>

				
				<div class="problems" aria-live="polite">
					${((q=c(r,"problems",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["problem"]=(true===q)?v:q[v];r["REPEAT"]["problem"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<button type="button" class="pure-button problem"${((q=c(r,"problem/text",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-myopie-id="${q}"`:(true!==q?``:` data-myopie-id`))}${((q=c(r,"problem/action",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-action="${q}"`:(true!==q?``:` data-action`))}${((q=c(r,"problem/text",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` title="${q}"`:(true!==q?``:` title`))}>${((q=c(r,"problem/text",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</button>`;}},""):"")}${(delete r["REPEAT"]["problem"],delete r["problem"],"")}
				</div>

				
				<nav class="tab-bar" role="tablist" aria-label="Panel sections">
					${((q=c(r,"tabs",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["tab"]=(true===q)?v:q[v];r["REPEAT"]["tab"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<button type="button" role="tab"${((q=c(r,"tab/id",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` id="${q}"`:(true!==q?``:` id`))}${((q=c(r,"tab/tab",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-tab="${q}"`:(true!==q?``:` data-tab`))}${((q=c(r,"tab/controls",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-controls="${q}"`:(true!==q?``:` aria-controls`))}${((q=c(r,"tab/ariaSelected",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-selected="${q}"`:(true!==q?``:` aria-selected`))}${((q=c(r,"tab/tabIndex",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` tabindex="${q}"`:(true!==q?``:` tabindex`))}${((q=c(r,"tab/ariaLabel",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-label="${q}"`:(true!==q?``:` aria-label`))}${((q=c(r,"tab/unsavedClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class`))}>${((q=c(r,"tab/label",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</button>`;}},""):"")}${(delete r["REPEAT"]["tab"],delete r["tab"],"")}
				</nav>
			</div>
		</div>

		
		<div id="question" popover role="alertdialog" aria-labelledby="question-text">
			<p id="question-text">${((q=c(r,"question/text",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</p>
			<button type="button" class="pure-button" data-action="answerYes">${((q=c(r,"question/answer",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</button>
			<button type="button" class="pure-button" autofocus popovertarget="question" popovertargetaction="hide">Cancel</button>
		</div>

		
		${c(r,"copyFeedback",3)?`<div class="copy-feedback" role="status" aria-live="polite">${((q=c(r,"copyFeedback",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</div>`:``}

		
		<div class="content">
			
			${c(r,"errors",3)?`<div aria-live="polite">
				<p>Validation errors:</p>
				<ul>
					${((q=c(r,"errors",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["err"]=(true===q)?v:q[v];r["REPEAT"]["err"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<li>${((q=c(r,"err",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</li>`;}},""):"")}${(delete r["REPEAT"]["err"],delete r["err"],"")}
				</ul>
			</div>`:``}

			
			${c(r,"config",3)?`<section id="panel-themes" role="tabpanel" aria-labelledby="tab-themes" data-panel="themes"${((q=c(r,"tabs/0/panelClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class`))}>
			<div class="section-body pure-form pure-form-stacked"${c(r,"savingThemes",3)?` inert`:``}${((q=c(r,"savingThemesAria",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-busy="${q}"`:(true!==q?``:` aria-busy`))}>
				<h2>Themes</h2>
				${c(r,"savingThemes",3)?`<div class="save-overlay"></div>`:``}
				<div class="theme-cards" data-collection="themes">
					${((q=c(r,"config/themes",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["row"]=(true===q)?v:q[v];r["REPEAT"]["row"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<div class="theme-card"${((q=c(r,"REPEAT/row/index"),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-idx="${q}"`:(true!==q?``:` data-idx`))}${((q=c(r,"REPEAT/row/index"),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-row-index="${q}"`:(true!==q?``:` data-row-index`))}>
						<div class="theme-drag" data-drag-handle draggable="true" aria-hidden="true">⠿</div>
						<div class="theme-body">
							<div class="theme-params">
								<select data-field="band" aria-label="Band" autocomplete="off">
									${((q=c(r,"row/options",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["opt"]=(true===q)?v:q[v];r["REPEAT"]["opt"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<option${((q=c(r,"opt/value",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}${c(r,"opt/selected",3)?` selected`:``}>${((q=c(r,"opt/label",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</option>`;}},""):"")}${(delete r["REPEAT"]["opt"],delete r["opt"],"")}
								</select>
								<label class="duration">Duration (s) <input type="number" data-field="audioDuration" autocomplete="off" min="10" max="600"${((q=c(r,"row/audioDuration",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}${((q=c(r,"row/audioDurationPlaceholder",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` placeholder="${q}"`:(true!==q?``:` placeholder`))}/></label>
								<button data-action="toggleTheme" aria-label="Toggle theme enabled" title="Enabled"${((q=c(r,"row/ariaPressed",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-pressed="${q}"`:(true!==q?``:` aria-pressed`))}${((q=c(r,"row/enabledClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class="switch"`))}><span class="knob"></span></button>
								<button data-action="setNext" aria-label="Play next" title="Play next"${((q=c(r,"row/nextAriaPressed",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-pressed="${q}"`:(true!==q?``:` aria-pressed`))}${((q=c(r,"row/nextBtnClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class="pure-button next-btn"`))}>next</button>
								<button class="pure-button" data-action="resetTheme" aria-label="Reset play counter" title="Reset play counter">↻</button>
								<button class="pure-button" data-action="removeTheme" aria-label="Remove theme" title="Remove">✕</button>
								<button class="pure-button" data-action="moveThemeUp" aria-label="Move theme up" title="Move theme up"${c(r,"row/moveUpDisabled",3)?` disabled`:``}>↑</button>
								<button class="pure-button" data-action="moveThemeDown" aria-label="Move theme down" title="Move theme down"${c(r,"row/moveDownDisabled",3)?` disabled`:``}>↓</button>
								<span class="song-index" aria-label="Next mp3 index" title="Next mp3 index">${((q=c(r,"row/songIndex",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</span>
							</div>
							<textarea data-field="prompt" aria-label="Theme prompt" autocomplete="off" placeholder="empty = instrumental">${((q=c(r,"row/prompt",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</textarea>
							${c(r,"row/errorNote",3)?`<p class="endpoint-note" aria-live="polite">${((q=c(r,"row/errorNote",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</p>`:``}
						</div>
						${c(r,"row/ribbonLive",3)?`<span class="ribbon ribbon-live"><span>live now</span></span>`:``}
						${c(r,"row/ribbonNext",3)?`<span class="ribbon ribbon-next"><span>next</span></span>`:``}
					</div>`;}},""):"")}${(delete r["REPEAT"]["row"],delete r["row"],"")}
				</div>
				<button class="pure-button" data-action="addTheme" aria-describedby="add-theme-note"${c(r,"noSavedBand",3)?` disabled`:``}>Add entry</button>
				${c(r,"noSavedBand",3)?`<small id="add-theme-note">Add and save a band first.</small>`:``}
				<button class="pure-button" data-action="resetAll">Reset all plays</button>
				<button class="pure-button save" data-action="saveThemes"${c(r,"savingThemes",3)?` disabled`:``}>Save Themes</button>
				${c(r,"savingThemes",3)?`<span class="spinner"></span>`:``}
			</div>
		</section>`:``}

		
		${c(r,"config",3)?`<section id="panel-bands" role="tabpanel" aria-labelledby="tab-bands" data-panel="bands"${((q=c(r,"tabs/1/panelClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class`))}>
			<div class="section-body pure-form pure-form-stacked"${c(r,"savingBands",3)?` inert`:``}${((q=c(r,"savingBandsAria",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-busy="${q}"`:(true!==q?``:` aria-busy`))}>
				<h2>Bands</h2>
				${c(r,"savingBands",3)?`<div class="save-overlay"></div>`:``}
				<div class="theme-cards" data-collection="bands">
					${((q=c(r,"config/bands",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["entry"]=(true===q)?v:q[v];r["REPEAT"]["entry"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<div${((q=c(r,"REPEAT/entry/index"),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-idx="${q}"`:(true!==q?``:` data-idx`))}${((q=c(r,"entry/cardClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class`))}>
						<div class="theme-body">
							<div class="theme-params">
								<input type="text" data-field="name" aria-label="Band name" autocomplete="off" placeholder="Band name (generated on save)"${((q=c(r,"entry/name",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}${c(r,"entry/isNew",3)?` disabled`:``}/>
								<input type="text" data-field="language" aria-label="Language (ISO 639-1)" autocomplete="off" size="5" placeholder="en"${((q=c(r,"entry/language",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/>
								<button class="pure-button" data-action="removeBand" aria-label="Remove band" title="Remove">✕</button>
								<button class="pure-button" data-action="moveBandUp" aria-label="Move band up" title="Move band up"${c(r,"entry/moveUpDisabled",3)?` disabled`:``}>↑</button>
								<button class="pure-button" data-action="moveBandDown" aria-label="Move band down" title="Move band down"${c(r,"entry/moveDownDisabled",3)?` disabled`:``}>↓</button>
							</div>
							<textarea data-field="style" aria-label="Style" autocomplete="off" placeholder="Style (generated on save for new bands)" rows="3"${c(r,"entry/isNew",3)?` disabled`:``}>${((q=c(r,"entry/style",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</textarea>
							<input type="text" data-field="description" aria-label="Description" autocomplete="off" placeholder="Music description"${((q=c(r,"entry/description",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/>
						</div>
					</div>`;}},""):"")}${(delete r["REPEAT"]["entry"],delete r["entry"],"")}
				</div>
				<button class="pure-button" data-action="addBand">Add entry</button>
				<button class="pure-button save" data-action="saveBands"${c(r,"savingBands",3)?` disabled`:``}>Save Bands</button>
				${c(r,"savingBands",3)?`<span class="spinner"></span>`:``}
			</div>
		</section>`:``}

		
		${c(r,"config",3)?`<section id="panel-endpoints" role="tabpanel" aria-labelledby="tab-endpoints" data-panel="endpoints"${((q=c(r,"tabs/2/panelClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class`))}>
			<div class="section-body pure-form pure-form-stacked"${c(r,"savingEndpoints",3)?` inert`:``}${((q=c(r,"savingEndpointsAria",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-busy="${q}"`:(true!==q?``:` aria-busy`))}>
				<h2>Endpoints</h2>
				${c(r,"savingEndpoints",3)?`<div class="save-overlay"></div>`:``}
				<h2>Audio</h2>
				<div class="endpoint-group">
					<div class="service-fields">
						<label>Audio URL: <input type="url" name="audio-url" autocomplete="url" data-path="config/audio/url"${((q=c(r,"config/audio/url",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
						<label>API Key: <input type="password" name="audio-api-key" autocomplete="off" data-path="config/audio/apiKey"${((q=c(r,"config/audio/apiKey",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
					</div>
					<label>API:
						<select name="audio-api" autocomplete="off" data-path="config/audio/api">
							<option value="acestep">acestep</option>
							<option value="acestep.cpp">acestep.cpp</option>
							<option value="audio.cpp">audio.cpp</option>
						</select>
					</label>
					${c(r,"audioView/audioCpp",3)?`<div class="endpoint-model-row audio-model">
						<label>Model:
							<select name="audio-model" autocomplete="off" data-path="config/audio/model"${c(r,"audioView/modelDisabled",3)?` disabled`:``}>
								<option value="">—</option>
								${((q=c(r,"audioView/modelOptions",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["opt"]=(true===q)?v:q[v];r["REPEAT"]["opt"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<option${((q=c(r,"opt/value",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-myopie-id="${q}"`:(true!==q?``:` data-myopie-id`))}${((q=c(r,"opt/value",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}${c(r,"opt/selected",3)?` selected`:``}>${((q=c(r,"opt/label",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</option>`;}},""):"")}${(delete r["REPEAT"]["opt"],delete r["opt"],"")}
							</select>
						</label>
						<button class="pure-button" data-action="refreshAudioModels" title="Refresh model list"${c(r,"audioModelsLoading",3)?` disabled`:``}>Refresh</button>
						${c(r,"audioModelsLoading",3)?`<span class="spinner"></span>`:``}
						${c(r,"audioModelsError",3)?`<p class="endpoint-note" aria-live="polite">${((q=c(r,"audioModelsError",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</p>`:``}
					</div>`:``}
					${c(r,"status/audioError",3)?`<p class="endpoint-note" aria-live="polite">${((q=c(r,"status/audioError",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</p>`:``}
					${c(r,"config/audio/apiKeySet",3)?`<small>API key saved for this server: leave the field empty to keep it. <button class="pure-button" data-action="removeAudioKey">Remove key</button></small>`:``}
				</div>
				<h2>Text in use</h2>
				<div class="endpoint-group">
					<div class="endpoint-model-row">
						<label>Service:
							<select name="text-service" autocomplete="off"${c(r,"textView/serviceDisabled",3)?` disabled`:``}>
								${((q=c(r,"textView/serviceOptions",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["opt"]=(true===q)?v:q[v];r["REPEAT"]["opt"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<option${((q=c(r,"opt/value",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-myopie-id="${q}"`:(true!==q?``:` data-myopie-id`))}${((q=c(r,"opt/value",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}${c(r,"opt/selected",3)?` selected`:``}>${((q=c(r,"opt/label",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</option>`;}},""):"")}${(delete r["REPEAT"]["opt"],delete r["opt"],"")}
							</select>
						</label>
						<label>Model:
							<select name="text-model" autocomplete="off"${((q=c(r,"textView/modelPath",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-path="${q}"`:(true!==q?``:` data-path`))}${c(r,"textView/modelDisabled",3)?` disabled`:``}>
								<option value="">—</option>
								${((q=c(r,"textView/modelOptions",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["opt"]=(true===q)?v:q[v];r["REPEAT"]["opt"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<option${((q=c(r,"opt/value",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-myopie-id="${q}"`:(true!==q?``:` data-myopie-id`))}${((q=c(r,"opt/value",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}${c(r,"opt/selected",3)?` selected`:``}>${((q=c(r,"opt/label",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</option>`;}},""):"")}${(delete r["REPEAT"]["opt"],delete r["opt"],"")}
							</select>
						</label>
						<label>Thinking:
							<select name="text-level" autocomplete="off"${((q=c(r,"textView/levelPath",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-path="${q}"`:(true!==q?``:` data-path`))}${c(r,"textView/levelDisabled",3)?` disabled`:``}>
								<option value="">${((q=c(r,"textView/levelDefault/label",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</option>
								${((q=c(r,"textView/levelOptions",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["opt"]=(true===q)?v:q[v];r["REPEAT"]["opt"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<option${((q=c(r,"opt/value",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-myopie-id="${q}"`:(true!==q?``:` data-myopie-id`))}${((q=c(r,"opt/value",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}${c(r,"opt/selected",3)?` selected`:``}>${((q=c(r,"opt/label",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</option>`;}},""):"")}${(delete r["REPEAT"]["opt"],delete r["opt"],"")}
							</select>
						</label>
						<button class="pure-button" data-action="refreshModels" title="Refresh model list"${c(r,"modelsLoading",3)?` disabled`:``}>Refresh</button>
						${c(r,"modelsLoading",3)?`<span class="spinner"></span>`:``}
						${c(r,"modelsError",3)?`<p class="endpoint-note" aria-live="polite">${((q=c(r,"modelsError",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</p>`:``}
					</div>
					${c(r,"textView/levelNote",3)?`<small>${((q=c(r,"textView/levelNote",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</small>`:``}
					<small>Text API: <span>${((q=c(r,"status/textApi",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</span></small>
					${c(r,"textView/inUseNote",3)?`<small>${((q=c(r,"textView/inUseNote",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</small>`:``}
				</div>
				<h2>Text services</h2>
				<div class="theme-cards service-cards" data-collection="services">
					${((q=c(r,"textView/cards",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["card"]=(true===q)?v:q[v];r["REPEAT"]["card"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<div class="band-card"${((q=c(r,"card/key",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-myopie-id="${q}"`:(true!==q?``:` data-myopie-id`))}${((q=c(r,"REPEAT/card/index"),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` data-idx="${q}"`:(true!==q?``:` data-idx`))}>
						<label class="pure-checkbox"><input type="checkbox" data-field="enabled" autocomplete="off"${c(r,"card/enabled",3)?` checked`:``}/> Enabled</label>
						${c(r,"card/errorNote",3)?`<p class="endpoint-note" aria-live="polite">${((q=c(r,"card/errorNote",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</p>`:``}
						<div class="service-fields">
							<label>Name: <input type="text" data-field="name" autocomplete="off"${((q=c(r,"card/name",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}${((q=c(r,"card/namePlaceholder",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` placeholder="${q}"`:(true!==q?``:` placeholder`))}/></label>
							<label>Type:
								<select data-field="type" autocomplete="off">
									${((q=c(r,"card/typeOptions",1))&&"object"==typeof q&&((Array.isArray(q)&&(k=q,q=true))||(k=Object.keys(q)))&&k.length?k.reduce((o,v,i)=>{r["opt"]=(true===q)?v:q[v];r["REPEAT"]["opt"]={index:(true===q)?i:v,number:i+1,length:k.length,even:1==i%2,odd:0==i%2,first:0==i,last:k.length==i+1};{let q,k;return o+`<option${((q=c(r,"opt/value",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}${c(r,"opt/selected",3)?` selected`:``}>${((q=c(r,"opt/label",1),false!==q)&&("string"===typeof q||("number"===typeof q&&!isNaN(q)))?String(q).replace(f,m=>s[m]):(true!==q?``:``))}</option>`;}},""):"")}${(delete r["REPEAT"]["opt"],delete r["opt"],"")}
								</select>
							</label>
							<button class="pure-button service-remove" data-action="removeService" title="Remove"${((q=c(r,"card/removeLabel",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-label="${q}"`:(true!==q?``:` aria-label`))}>Remove</button>
						</div>
						<div class="service-fields">
							<label>URL: <input type="url" data-field="url" autocomplete="url"${((q=c(r,"card/url",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
							<label>API key: <input type="password" data-field="apiKey" autocomplete="off"></label>
						</div>
						${c(r,"card/apiKeySet",3)?`<small>API key saved for this server: leave the field empty to keep it. <button class="pure-button" data-action="removeServiceKey"${((q=c(r,"card/removeKeyLabel",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-label="${q}"`:(true!==q?``:` aria-label`))}>Remove key</button></small>`:``}
						<label class="pure-checkbox"><input type="checkbox" data-field="sessionHeader" autocomplete="off"${c(r,"card/sessionHeader",3)?` checked`:``}/> Send session header (OpenCode Go)</label>
					</div>`;}},""):"")}${(delete r["REPEAT"]["card"],delete r["card"],"")}
				</div>
				<button class="pure-button" data-action="addService">Add service</button>
				<button class="pure-button save" data-action="saveEndpoints"${c(r,"savingEndpoints",3)?` disabled`:``}>Save Endpoints</button>
				${c(r,"savingEndpoints",3)?`<span class="spinner"></span>`:``}
			</div>
		</section>`:``}

		
		${c(r,"config",3)?`<section id="panel-generation" role="tabpanel" aria-labelledby="tab-generation" data-panel="generation"${((q=c(r,"tabs/3/panelClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class`))}>
			<div class="section-body pure-form pure-form-stacked"${c(r,"savingGeneration",3)?` inert`:``}${((q=c(r,"savingGenerationAria",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-busy="${q}"`:(true!==q?``:` aria-busy`))}>
				<h2>Generation</h2>
				${c(r,"savingGeneration",3)?`<div class="save-overlay"></div>`:``}
				<label>Track duration (s): <input type="number" name="gen-audio-duration" autocomplete="off" data-path="config/generation/audioDuration" min="10" max="600"${((q=c(r,"config/generation/audioDuration",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
				<label>Steps: <input type="number" name="gen-inference-steps" autocomplete="off" data-path="config/generation/inferenceSteps" min="1" max="200" placeholder="Model default"${((q=c(r,"config/generation/inferenceSteps",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
				<label>Quality:
					<select name="gen-quality" autocomplete="off" data-path="config/generation/quality">
						<option value="">unset</option>
						<option value="0">0 (best)</option>
						<option value="1">1</option>
						<option value="2">2 (default)</option>
						<option value="3">3</option>
						<option value="4">4</option>
						<option value="5">5</option>
						<option value="6">6</option>
						<option value="7">7</option>
						<option value="8">8 (worst)</option>
					</select>
				</label>
				<label>Lookahead: <input type="number" name="gen-lookahead" autocomplete="off" data-path="config/generation/lookahead" min="1"${((q=c(r,"config/generation/lookahead",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
				<label class="pure-checkbox"><input type="checkbox" name="gen-disable-rejected" autocomplete="off" data-path="config/generation/disableRejectedThemes"${c(r,"config/generation/disableRejectedThemes",3)?` checked`:``}/> Turn off a theme when the audio server rejects its song</label>
				<label>Station name: <input type="text" name="station-name" autocomplete="off" data-path="config/stationName"${((q=c(r,"config/stationName",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
				<label>Listen host: <input type="text" name="listen-host" autocomplete="off" data-path="config/listen/host"${((q=c(r,"config/listen/host",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
				<label>Listen port: <input type="number" name="listen-port" autocomplete="off" data-path="config/listen/port"${((q=c(r,"config/listen/port",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
				<small>⚠ Host and port require restart</small>
				<button class="pure-button save" data-action="saveGeneration"${c(r,"savingGeneration",3)?` disabled`:``}>Save Settings</button>
				${c(r,"savingGeneration",3)?`<span class="spinner"></span>`:``}
			</div>
		</section>`:``}

		
		${c(r,"config",3)?`<section id="panel-stream" role="tabpanel" aria-labelledby="tab-stream" data-panel="stream"${((q=c(r,"tabs/4/panelClass",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` class="${q}"`:(true!==q?``:` class`))}>
			<div class="section-body pure-form pure-form-stacked"${c(r,"savingStream",3)?` inert`:``}${((q=c(r,"savingStreamAria",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` aria-busy="${q}"`:(true!==q?``:` aria-busy`))}>
				<h2>Stream Listener</h2>
				${c(r,"savingStream",3)?`<div class="save-overlay"></div>`:``}
				<label>Stream host: <input type="text" name="stream-host" autocomplete="off" data-path="streamHost" placeholder="empty = /stream on admin listener"${((q=c(r,"streamHost",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
				<label>Stream port: <input type="number" name="stream-port" autocomplete="off" data-path="streamPort" min="1" max="65535"${((q=c(r,"streamPort",1),false!==q)&&((q&&"string"===typeof q)||("number"===typeof q&&!isNaN(q)))?` value="${q}"`:(true!==q?``:` value`))}/></label>
				<small>⚠ Requires restart. Set BOTH host and port to enable; leave empty to serve /stream on the admin listener.</small>
				<button class="pure-button save" data-action="saveStream"${c(r,"savingStream",3)?` disabled`:``}>Save Stream Listener</button>
				${c(r,"savingStream",3)?`<span class="spinner"></span>`:``}
			</div>
		</section>`:``}
		</div>
`).trim()}
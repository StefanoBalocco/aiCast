<!-- Page heading -->
		<h1 class="visually-hidden">aiCast control panel</h1>

		<!-- Console rail -->
		<div class="console-header">
			<div class="console-rail">
				<div class="status-strip">
					<div>
						<span class="lamp" aria-hidden="true" data-tdal-attributes="class status/lampClass"></span>
						<span class="air-state" data-tdal-attributes="class status/airStateClass" data-tdal-content="status/airStateText"></span>
					</div>
					<div>
						<span class="listener-count" data-tdal-content="status/listeners"></span>
						<span class="seg-label">Listeners</span>
					</div>
					<div class="now-playing" aria-live="polite">
						<span class="seg-value" data-tdal-content="status/bandName"></span>
						<span class="seg-sep">—</span>
						<span class="seg-value" data-tdal-content="status/title"></span>
						<span class="seg-value" data-tdal-content="status/index"></span>
					</div>
					<div data-tdal-condition="status/readyVisible">
						<progress aria-label="Songs ready" data-tdal-attributes="value status/readyCount ;; max config/generation/lookahead"></progress>
						<span class="seg-label">Ready</span>
					</div>
					<div data-tdal-condition="status/generating">
						<span class="seg-label">Rendering</span>
						<span class="spinner" aria-hidden="true"></span>
					</div>
					<div>
						<span class="seg-value" data-tdal-content="status/totalPlays"></span>
						<span class="seg-label">Played</span>
						<button class="pure-button" data-action="resetTotalPlays" aria-label="Reset songs played" title="Reset songs played">↻</button>
					</div>
					<div class="stream-url">
						<button type="button" class="pure-button listen" data-action="toggleListen" data-tdal-content="listenText"></button>
						<a data-tdal-attributes="href streamUrl;;title streamUrl" data-tdal-content="streamUrl"></a>
						<button class="pure-button copy-chip" data-action="copyStream">Copy</button>
					</div>
				</div>

				<!-- Problems -->
				<div class="problems" aria-live="polite">
					<button type="button" class="pure-button problem" data-tdal-repeat="problem problems" data-tdal-attributes="data-myopie-id problem/text ;; data-action problem/action ;; title problem/text" data-tdal-content="problem/text"></button>
				</div>

				<!-- Tab rail -->
				<nav class="tab-bar" role="tablist" aria-label="Panel sections">
					<button type="button" role="tab" data-tdal-repeat="tab tabs" data-tdal-attributes="id tab/id ;; data-tab tab/tab ;; aria-controls tab/controls ;; aria-selected tab/ariaSelected ;; tabindex tab/tabIndex ;; aria-label tab/ariaLabel ;; class tab/unsavedClass" data-tdal-content="tab/label"></button>
				</nav>
			</div>
		</div>

		<!-- Question beside the pressed button -->
		<div id="question" popover role="alertdialog" aria-labelledby="question-text">
			<p id="question-text" data-tdal-content="question/text"></p>
			<button type="button" class="pure-button" data-action="answerYes" data-tdal-content="question/answer"></button>
			<button type="button" class="pure-button" autofocus popovertarget="question" popovertargetaction="hide">Cancel</button>
		</div>

		<!-- Copy feedback -->
		<div class="copy-feedback" data-tdal-condition="copyFeedback" data-tdal-content="copyFeedback" role="status" aria-live="polite"></div>

		<!-- Panel content -->
		<div class="content">
			<!-- Error area -->
			<div data-tdal-condition="errors" aria-live="polite">
				<p>Validation errors:</p>
				<ul>
					<li data-tdal-repeat="err errors" data-tdal-content="err"></li>
				</ul>
			</div>

			<!-- Themes -->
			<section id="panel-themes" role="tabpanel" aria-labelledby="tab-themes" data-panel="themes" data-tdal-condition="config" data-tdal-attributes="class tabs/0/panelClass">
			<div class="section-body pure-form pure-form-stacked" data-tdal-attributes="inert? savingThemes;;aria-busy savingThemesAria">
				<h2>Themes</h2>
				<div data-tdal-condition="savingThemes" class="save-overlay"></div>
				<div class="theme-cards" data-collection="themes">
					<div class="theme-card" data-tdal-repeat="row config/themes" data-tdal-attributes="data-idx REPEAT/row/index ;; data-row-index REPEAT/row/index">
						<div class="theme-drag" data-drag-handle draggable="true" aria-hidden="true">⠿</div>
						<div class="theme-body">
							<div class="theme-params">
								<select data-field="band" aria-label="Band" autocomplete="off">
									<option data-tdal-repeat="opt row/options" data-tdal-attributes="value opt/value ;; selected? opt/selected" data-tdal-content="opt/label"></option>
								</select>
								<label class="duration">Duration (s) <input type="number" data-field="audioDuration" autocomplete="off" data-tdal-attributes="value row/audioDuration ;; placeholder row/audioDurationPlaceholder" min="10" max="600"></label>
								<button class="switch" data-action="toggleTheme" aria-label="Toggle theme enabled" data-tdal-attributes="aria-pressed row/ariaPressed ;; class row/enabledClass" title="Enabled"><span class="knob"></span></button>
								<button class="pure-button next-btn" data-action="setNext" aria-label="Play next" data-tdal-attributes="aria-pressed row/nextAriaPressed ;; class row/nextBtnClass" title="Play next">next</button>
								<button class="pure-button" data-action="resetTheme" aria-label="Reset play counter" title="Reset play counter">↻</button>
								<button class="pure-button" data-action="removeTheme" aria-label="Remove theme" title="Remove">✕</button>
								<button class="pure-button" data-action="moveThemeUp" data-tdal-attributes="disabled? row/moveUpDisabled" aria-label="Move theme up" title="Move theme up">↑</button>
								<button class="pure-button" data-action="moveThemeDown" data-tdal-attributes="disabled? row/moveDownDisabled" aria-label="Move theme down" title="Move theme down">↓</button>
								<span class="song-index" aria-label="Next mp3 index" title="Next mp3 index" data-tdal-content="row/songIndex"></span>
							</div>
							<textarea data-field="prompt" aria-label="Theme prompt" autocomplete="off" data-tdal-content="row/prompt" placeholder="empty = instrumental"></textarea>
							<p class="endpoint-note" data-tdal-condition="row/errorNote" data-tdal-content="row/errorNote" aria-live="polite"></p>
						</div>
						<span class="ribbon ribbon-live" data-tdal-condition="row/ribbonLive"><span>live now</span></span>
						<span class="ribbon ribbon-next" data-tdal-condition="row/ribbonNext"><span>next</span></span>
					</div>
				</div>
				<button class="pure-button" data-action="addTheme" data-tdal-attributes="disabled? noSavedBand" aria-describedby="add-theme-note">Add entry</button>
				<small id="add-theme-note" data-tdal-condition="noSavedBand">Add and save a band first.</small>
				<button class="pure-button" data-action="resetAll">Reset all plays</button>
				<button class="pure-button save" data-action="saveThemes" data-tdal-attributes="disabled? savingThemes">Save Themes</button>
				<span data-tdal-condition="savingThemes" class="spinner"></span>
			</div>
		</section>

		<!-- Bands -->
		<section id="panel-bands" role="tabpanel" aria-labelledby="tab-bands" data-panel="bands" data-tdal-condition="config" data-tdal-attributes="class tabs/1/panelClass">
			<div class="section-body pure-form pure-form-stacked" data-tdal-attributes="inert? savingBands;;aria-busy savingBandsAria">
				<h2>Bands</h2>
				<div data-tdal-condition="savingBands" class="save-overlay"></div>
				<div class="theme-cards" data-collection="bands">
					<div data-tdal-repeat="entry config/bands" data-tdal-attributes="data-idx REPEAT/entry/index ;; class entry/cardClass">
						<div class="theme-body">
							<div class="theme-params">
								<input type="text" data-field="name" aria-label="Band name" autocomplete="off" data-tdal-attributes="value entry/name ;; disabled? entry/isNew" placeholder="Band name (generated on save)">
								<input type="text" data-field="language" aria-label="Language (ISO 639-1)" autocomplete="off" data-tdal-attributes="value entry/language" size="5" placeholder="en">
								<button class="pure-button" data-action="removeBand" aria-label="Remove band" title="Remove">✕</button>
								<button class="pure-button" data-action="moveBandUp" data-tdal-attributes="disabled? entry/moveUpDisabled" aria-label="Move band up" title="Move band up">↑</button>
								<button class="pure-button" data-action="moveBandDown" data-tdal-attributes="disabled? entry/moveDownDisabled" aria-label="Move band down" title="Move band down">↓</button>
							</div>
							<textarea data-field="style" aria-label="Style" autocomplete="off" data-tdal-attributes="disabled? entry/isNew" data-tdal-content="entry/style" placeholder="Style (generated on save for new bands)" rows="3"></textarea>
							<input type="text" data-field="description" aria-label="Description" autocomplete="off" data-tdal-attributes="value entry/description" placeholder="Music description">
						</div>
					</div>
				</div>
				<button class="pure-button" data-action="addBand">Add entry</button>
				<button class="pure-button save" data-action="saveBands" data-tdal-attributes="disabled? savingBands">Save Bands</button>
				<span data-tdal-condition="savingBands" class="spinner"></span>
			</div>
		</section>

		<!-- Endpoints -->
		<section id="panel-endpoints" role="tabpanel" aria-labelledby="tab-endpoints" data-panel="endpoints" data-tdal-condition="config" data-tdal-attributes="class tabs/2/panelClass">
			<div class="section-body pure-form pure-form-stacked" data-tdal-attributes="inert? savingEndpoints;;aria-busy savingEndpointsAria">
				<h2>Endpoints</h2>
				<div data-tdal-condition="savingEndpoints" class="save-overlay"></div>
				<h2>Audio</h2>
				<div class="endpoint-group">
					<div class="service-fields">
						<label>Audio URL: <input type="url" name="audio-url" autocomplete="url" data-path="config/audio/url" data-tdal-attributes="value config/audio/url"></label>
						<label>API Key: <input type="password" name="audio-api-key" autocomplete="off" data-path="config/audio/apiKey" data-tdal-attributes="value config/audio/apiKey"></label>
					</div>
					<label>API:
						<select name="audio-api" autocomplete="off" data-path="config/audio/api">
							<option value="acestep">acestep</option>
							<option value="acestep.cpp">acestep.cpp</option>
							<option value="audio.cpp">audio.cpp</option>
						</select>
					</label>
					<div class="endpoint-model-row audio-model" data-tdal-condition="audioView/audioCpp">
						<label>Model:
							<select name="audio-model" autocomplete="off" data-path="config/audio/model" data-tdal-attributes="disabled? audioView/modelDisabled">
								<option value="">—</option>
								<option data-tdal-repeat="opt audioView/modelOptions" data-tdal-attributes="data-myopie-id opt/value ;; value opt/value ;; selected? opt/selected" data-tdal-content="opt/label"></option>
							</select>
						</label>
						<button class="pure-button" data-action="refreshAudioModels" data-tdal-attributes="disabled? audioModelsLoading" title="Refresh model list">Refresh</button>
						<span data-tdal-condition="audioModelsLoading" class="spinner"></span>
						<p class="endpoint-note" data-tdal-condition="audioModelsError" data-tdal-content="audioModelsError" aria-live="polite"></p>
					</div>
					<p class="endpoint-note" data-tdal-condition="status/audioError" data-tdal-content="status/audioError" aria-live="polite"></p>
					<small data-tdal-condition="config/audio/apiKeySet">API key saved for this server: leave the field empty to keep it. <button class="pure-button" data-action="removeAudioKey">Remove key</button></small>
				</div>
				<h2>Text in use</h2>
				<div class="endpoint-group">
					<div class="endpoint-model-row">
						<label>Service:
							<select name="text-service" autocomplete="off" data-tdal-attributes="disabled? textView/serviceDisabled">
								<option data-tdal-repeat="opt textView/serviceOptions" data-tdal-attributes="data-myopie-id opt/value ;; value opt/value ;; selected? opt/selected" data-tdal-content="opt/label"></option>
							</select>
						</label>
						<label>Model:
							<select name="text-model" autocomplete="off" data-tdal-attributes="data-path textView/modelPath ;; disabled? textView/modelDisabled">
								<option value="">—</option>
								<option data-tdal-repeat="opt textView/modelOptions" data-tdal-attributes="data-myopie-id opt/value ;; value opt/value ;; selected? opt/selected" data-tdal-content="opt/label"></option>
							</select>
						</label>
						<label>Thinking:
							<select name="text-level" autocomplete="off" data-tdal-attributes="data-path textView/levelPath ;; disabled? textView/levelDisabled">
								<option value="" data-tdal-content="textView/levelDefault/label"></option>
								<option data-tdal-repeat="opt textView/levelOptions" data-tdal-attributes="data-myopie-id opt/value ;; value opt/value ;; selected? opt/selected" data-tdal-content="opt/label"></option>
							</select>
						</label>
						<button class="pure-button" data-action="refreshModels" data-tdal-attributes="disabled? modelsLoading" title="Refresh model list">Refresh</button>
						<span data-tdal-condition="modelsLoading" class="spinner"></span>
						<p class="endpoint-note" data-tdal-condition="modelsError" data-tdal-content="modelsError" aria-live="polite"></p>
					</div>
					<small data-tdal-condition="textView/levelNote" data-tdal-content="textView/levelNote"></small>
					<small>Text API: <span data-tdal-content="status/textApi"></span></small>
					<small data-tdal-condition="textView/inUseNote" data-tdal-content="textView/inUseNote"></small>
				</div>
				<h2>Text services</h2>
				<div class="theme-cards service-cards" data-collection="services">
					<div class="band-card" data-tdal-repeat="card textView/cards" data-tdal-attributes="data-myopie-id card/key ;; data-idx REPEAT/card/index">
						<label class="pure-checkbox"><input type="checkbox" data-field="enabled" autocomplete="off" data-tdal-attributes="checked? card/enabled"> Enabled</label>
						<p class="endpoint-note" data-tdal-condition="card/errorNote" data-tdal-content="card/errorNote" aria-live="polite"></p>
						<div class="service-fields">
							<label>Name: <input type="text" data-field="name" autocomplete="off" data-tdal-attributes="value card/name ;; placeholder card/namePlaceholder"></label>
							<label>Type:
								<select data-field="type" autocomplete="off">
									<option data-tdal-repeat="opt card/typeOptions" data-tdal-attributes="value opt/value ;; selected? opt/selected" data-tdal-content="opt/label"></option>
								</select>
							</label>
							<button class="pure-button service-remove" data-action="removeService" title="Remove" data-tdal-attributes="aria-label card/removeLabel">Remove</button>
						</div>
						<div class="service-fields">
							<label>URL: <input type="url" data-field="url" autocomplete="url" data-tdal-attributes="value card/url"></label>
							<label>API key: <input type="password" data-field="apiKey" autocomplete="off"></label>
						</div>
						<small data-tdal-condition="card/apiKeySet">API key saved for this server: leave the field empty to keep it. <button class="pure-button" data-action="removeServiceKey" data-tdal-attributes="aria-label card/removeKeyLabel">Remove key</button></small>
						<label class="pure-checkbox"><input type="checkbox" data-field="sessionHeader" autocomplete="off" data-tdal-attributes="checked? card/sessionHeader"> Send session header (OpenCode Go)</label>
					</div>
				</div>
				<button class="pure-button" data-action="addService">Add service</button>
				<button class="pure-button save" data-action="saveEndpoints" data-tdal-attributes="disabled? savingEndpoints">Save Endpoints</button>
				<span data-tdal-condition="savingEndpoints" class="spinner"></span>
			</div>
		</section>

		<!-- Generation & Station -->
		<section id="panel-generation" role="tabpanel" aria-labelledby="tab-generation" data-panel="generation" data-tdal-condition="config" data-tdal-attributes="class tabs/3/panelClass">
			<div class="section-body pure-form pure-form-stacked" data-tdal-attributes="inert? savingGeneration;;aria-busy savingGenerationAria">
				<h2>Generation</h2>
				<div data-tdal-condition="savingGeneration" class="save-overlay"></div>
				<label>Track duration (s): <input type="number" name="gen-audio-duration" autocomplete="off" data-path="config/generation/audioDuration" data-tdal-attributes="value config/generation/audioDuration" min="10" max="600"></label>
				<label>Steps: <input type="number" name="gen-inference-steps" autocomplete="off" data-path="config/generation/inferenceSteps" data-tdal-attributes="value config/generation/inferenceSteps" min="1" max="200" placeholder="Model default"></label>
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
				<label>Lookahead: <input type="number" name="gen-lookahead" autocomplete="off" data-path="config/generation/lookahead" data-tdal-attributes="value config/generation/lookahead" min="1"></label>
				<label class="pure-checkbox"><input type="checkbox" name="gen-disable-rejected" autocomplete="off" data-path="config/generation/disableRejectedThemes" data-tdal-attributes="checked? config/generation/disableRejectedThemes"> Turn off a theme when the audio server rejects its song</label>
				<label>Station name: <input type="text" name="station-name" autocomplete="off" data-path="config/stationName" data-tdal-attributes="value config/stationName"></label>
				<label>Listen host: <input type="text" name="listen-host" autocomplete="off" data-path="config/listen/host" data-tdal-attributes="value config/listen/host"></label>
				<label>Listen port: <input type="number" name="listen-port" autocomplete="off" data-path="config/listen/port" data-tdal-attributes="value config/listen/port"></label>
				<small>⚠ Host and port require restart</small>
				<button class="pure-button save" data-action="saveGeneration" data-tdal-attributes="disabled? savingGeneration">Save Settings</button>
				<span data-tdal-condition="savingGeneration" class="spinner"></span>
			</div>
		</section>

		<!-- Stream Listener -->
		<section id="panel-stream" role="tabpanel" aria-labelledby="tab-stream" data-panel="stream" data-tdal-condition="config" data-tdal-attributes="class tabs/4/panelClass">
			<div class="section-body pure-form pure-form-stacked" data-tdal-attributes="inert? savingStream;;aria-busy savingStreamAria">
				<h2>Stream Listener</h2>
				<div data-tdal-condition="savingStream" class="save-overlay"></div>
				<label>Stream host: <input type="text" name="stream-host" autocomplete="off" data-path="streamHost" data-tdal-attributes="value streamHost" placeholder="empty = /stream on admin listener"></label>
				<label>Stream port: <input type="number" name="stream-port" autocomplete="off" data-path="streamPort" data-tdal-attributes="value streamPort" min="1" max="65535"></label>
				<small>⚠ Requires restart. Set BOTH host and port to enable; leave empty to serve /stream on the admin listener.</small>
				<button class="pure-button save" data-action="saveStream" data-tdal-attributes="disabled? savingStream">Save Stream Listener</button>
				<span data-tdal-condition="savingStream" class="spinner"></span>
			</div>
		</section>
		</div>

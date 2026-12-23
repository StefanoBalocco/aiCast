import test from 'ava';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const wwwDir: string = path.resolve( 'www' );

interface HashAsset {
	fileName: string;
	token: string;
}

interface TsBuildVariable {
	name: string;
	type: string;
	value: string | [ string, string ];
}

interface TsBuildHtmlTemplate {
	variables: TsBuildVariable[];
}

interface TsBuildTarget {
	target: string;
	templatesHtml?: TsBuildHtmlTemplate[];
}

function contentHash( bytes: Buffer ): string {
	return createHash( 'shake256', { outputLength: 12 } ).update( bytes ).digest( 'base64url' );
}

function isTsBuildVariable( value: unknown ): value is TsBuildVariable {
	let returnValue: boolean = false;
	if( 'object' === typeof value && value ) {
		const record: Record<string, unknown> = value as Record<string, unknown>;
		const rawValue: unknown = record.value;
		const isStringValue: boolean = 'string' === typeof rawValue;
		const isTupleValue: boolean = Array.isArray( rawValue ) && 2 === rawValue.length
			&& 'string' === typeof rawValue[ 0 ] && 'string' === typeof rawValue[ 1 ];
		if( 'string' === typeof record.name && 'string' === typeof record.type && ( isStringValue || isTupleValue ) ) {
			returnValue = true;
		}
	}
	return returnValue;
}

function isTsBuildHtmlTemplate( value: unknown ): value is TsBuildHtmlTemplate {
	let returnValue: boolean = false;
	if( 'object' === typeof value && value ) {
		const record: Record<string, unknown> = value as Record<string, unknown>;
		if( Array.isArray( record.variables ) && record.variables.every( isTsBuildVariable ) ) {
			returnValue = true;
		}
	}
	return returnValue;
}

function isTsBuildTarget( value: unknown ): value is TsBuildTarget {
	let returnValue: boolean = false;
	if( 'object' === typeof value && value ) {
		const record: Record<string, unknown> = value as Record<string, unknown>;
		if( 'string' === typeof record.target ) {
			if( 'undefined' === typeof record.templatesHtml ) {
				returnValue = true;
			} else if( Array.isArray( record.templatesHtml ) && record.templatesHtml.every( isTsBuildHtmlTemplate ) ) {
				returnValue = true;
			}
		}
	}
	return returnValue;
}

test( 'www contains exactly the seven production assets in sorted order', async ( t ) => {
	const files: string[] = ( await fs.readdir( wwwDir ) ).sort();
	t.deepEqual( files, [ 'app.min.js', 'error-messages.min.js', 'index.html', 'panel-nav.min.js', 'panel.min.mjs', 'style.css', 'text-services.min.js' ] );
} );

test( 'www publishes no normal browser modules', async ( t ) => {
	const files: string[] = await fs.readdir( wwwDir );
	for( const forbidden of [ 'app.js', 'panel.mjs', 'panel-nav.js', 'error-messages.js', 'text-services.js' ] as string[] ) {
		t.false( files.includes( forbidden ), `${ forbidden } must not be published to www` );
	}
} );

test( 'www/index.html is a valid production page with resolved build directives', async ( t ) => {
	const html: string = await fs.readFile( path.join( wwwDir, 'index.html' ), 'utf8' );
	t.true( html.includes( '<html lang="en"' ), 'document language must be English' );
	t.true( html.includes( '"#frontend/panel": "./panel.min.mjs"' ), 'panel alias must map to the minified renderer' );
	t.true( html.includes( '"#frontend/panel-nav.js": "./panel-nav.min.js"' ), 'panel-nav alias must map to the minified helper' );
	t.true( html.includes( '"#frontend/error-messages.js": "./error-messages.min.js"' ), 'error-messages alias must map to the minified helper' );
	t.true( html.includes( '"#frontend/text-services.js": "./text-services.min.js"' ), 'text-services alias must map to the minified helper' );
	const myopieMatch: RegExpMatchArray | null = html.match( /"@stefanobalocco\/myopie\.js":\s*"([^"]+)"/ );
	t.truthy( myopieMatch, 'Myopie import-map entry must be present' );
	if( myopieMatch ) {
		const myopieUrl: string = myopieMatch[ 1 ];
		t.is( myopieUrl, 'https://cdn.jsdelivr.net/npm/@stefanobalocco/myopie.js@2/dist/myopie.min.js', 'Myopie must resolve from the @2 major range so the browser loads the latest compatible 2.x APIs' );
		t.false( /@2\.\d+\.\d+/.test( myopieUrl ), 'Myopie must not be pinned to an exact version' );
	}
	t.true( html.includes( '<meta name="theme-color" content="#14100b">' ), 'theme-color meta must match the dark page background' );
	t.true( html.includes( '<meta name="color-scheme" content="dark">' ), 'color-scheme meta must declare dark' );
	t.true( html.includes( 'class="skip-link" href="#app"' ), 'a keyboard-focusable skip link must target #app' );
} );

test( 'www/index.html carries the shake256-96 content hash of every published asset', async ( t ) => {
	const html: string = await fs.readFile( path.join( wwwDir, 'index.html' ), 'utf8' );
	const pageDocument: Document = new JSDOM( html ).window.document;

	const hashOccurrences: RegExpMatchArray | null = html.match( /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{16}(?![A-Za-z0-9_-])/g );
	t.is( hashOccurrences?.length ?? 0, 3, 'the shake256-96 tokens must appear exactly three times, once per asset, and nowhere else' );

	const styleCssLinks: Element[] = Array.from( pageDocument.querySelectorAll( 'link[rel="stylesheet"]' ) ).filter( ( link: Element ): boolean => {
		const href: string = link.getAttribute( 'href' ) ?? '';
		return /^style\.css\?[A-Za-z0-9_-]{16}$/.test( href );
	} );
	t.is( styleCssLinks.length, 1, 'exactly one stylesheet link must carry the style.css shake256-96 token' );
	const styleCssHref: string = styleCssLinks[ 0 ]?.getAttribute( 'href' ) ?? '';
	const styleCssToken: string = styleCssHref.match( /^style\.css\?([A-Za-z0-9_-]{16})$/ )?.[ 1 ] ?? '';

	const moduleScripts: Element[] = Array.from( pageDocument.querySelectorAll( 'script[type="module"]' ) ).filter( ( script: Element ): boolean => {
		const src: string = script.getAttribute( 'src' ) ?? '';
		return /^app\.min\.js\?[A-Za-z0-9_-]{16}$/.test( src );
	} );
	t.is( moduleScripts.length, 1, 'exactly one module script must carry the app.min.js shake256-96 token' );
	const appMinJsSrc: string = moduleScripts[ 0 ]?.getAttribute( 'src' ) ?? '';
	const appMinJsToken: string = appMinJsSrc.match( /^app\.min\.js\?([A-Za-z0-9_-]{16})$/ )?.[ 1 ] ?? '';

	const panelRendererElements: Element[] = Array.from( pageDocument.querySelectorAll( '[data-panel-renderer]' ) );
	t.is( panelRendererElements.length, 1, 'exactly one element must carry the data-panel-renderer attribute' );
	t.is( panelRendererElements[ 0 ], pageDocument.body, 'the data-panel-renderer attribute must live on the body element' );
	const panelRendererValue: string = panelRendererElements[ 0 ]?.getAttribute( 'data-panel-renderer' ) ?? '';
	const panelMinMjsToken: string = panelRendererValue.match( /^\.\/panel\.min\.mjs\?([A-Za-z0-9_-]{16})$/ )?.[ 1 ] ?? '';

	const assetTokens: HashAsset[] = [
		{ fileName: 'style.css', token: styleCssToken },
		{ fileName: 'app.min.js', token: appMinJsToken },
		{ fileName: 'panel.min.mjs', token: panelMinMjsToken }
	];
	for( const assetToken of assetTokens ) {
		const bytes: Buffer = await fs.readFile( path.join( wwwDir, assetToken.fileName ) );
		const digest: string = contentHash( bytes );
		t.is( assetToken.token, digest, `${ assetToken.fileName } query token must equal its shake256-96 content hash` );
	}
} );

test( 'tsBuild.json pins the three shake256-96 tuple variables for the frontend page', async ( t ) => {
	const tsBuildText: string = await fs.readFile( path.resolve( 'tsBuild.json' ), 'utf8' );
	const tsBuildData: unknown = JSON.parse( tsBuildText );
	if( Array.isArray( tsBuildData ) && tsBuildData.every( isTsBuildTarget ) ) {
		const frontendTargets: TsBuildTarget[] = tsBuildData.filter( ( target: TsBuildTarget ): boolean => 'frontend' === target.target );
		t.is( frontendTargets.length, 1, 'tsBuild.json must declare exactly one frontend target' );
		const frontendTarget: TsBuildTarget | undefined = frontendTargets[ 0 ];
		if( frontendTarget ) {
			if( Array.isArray( frontendTarget.templatesHtml ) ) {
				const htmlTemplates: TsBuildHtmlTemplate[] = frontendTarget.templatesHtml;
				t.is( htmlTemplates.length, 1, 'the frontend target must declare exactly one templatesHtml entry' );
				const variables: TsBuildVariable[] = htmlTemplates[ 0 ]?.variables ?? [];
				const expectedVariables: TsBuildVariable[] = [
					{ name: 'hashStyleCss', type: 'hash-shake256-96', value: [ '../www/style.css', '' ] },
					{ name: 'hashAppMinJs', type: 'hash-shake256-96', value: [ '../www/app.min.js', '' ] },
					{ name: 'hashPanelMinMjs', type: 'hash-shake256-96', value: [ '../www/panel.min.mjs', '.' ] }
				];
				t.deepEqual( variables, expectedVariables, 'the frontend templatesHtml.variables must be exactly the three shake256-96 tuple entries' );
				const mtimeVariables: TsBuildVariable[] = variables.filter( ( variable: TsBuildVariable ): boolean => 'mtime' === variable.type );
				t.is( mtimeVariables.length, 0, 'no templatesHtml variable may use the mtime type' );
			} else {
				t.fail( 'the frontend target must declare a templatesHtml array' );
			}
		}
	} else {
		t.fail( 'tsBuild.json must be an array of well-formed build targets' );
	}
} );

test( 'www/index.html makes the skip-link target programmatically focusable', async ( t ) => {
	const html: string = await fs.readFile( path.join( wwwDir, 'index.html' ), 'utf8' );
	t.true( /<main id="app" tabindex="-1">/.test( html ), 'main#app must carry tabindex="-1" so the skip link can move focus to it' );
} );

test( 'www/style.css declares the dark color-scheme', async ( t ) => {
	const css: string = await fs.readFile( path.join( wwwDir, 'style.css' ), 'utf8' );
	t.true( /color-scheme:\s*dark/.test( css ), 'CSS must declare the dark color-scheme' );
} );

test( 'www/style.css reveals the skip link on keyboard focus only', async ( t ) => {
	const css: string = await fs.readFile( path.join( wwwDir, 'style.css' ), 'utf8' );
	t.true( css.includes( '.skip-link:focus-visible' ), 'skip link must reveal on :focus-visible' );
	t.false( css.includes( '.skip-link:focus {' ), 'skip link must not reveal on plain :focus' );
} );

test( 'www/style.css gives the theme-band select a full row on small phones', async ( t ) => {
	const css: string = await fs.readFile( path.join( wwwDir, 'style.css' ), 'utf8' );
	t.true( /@media \( max-width: 480px \) \{[\s\S]*?\.theme-params select \{\s*flex-basis: 100%;/.test( css ), 'theme-band select must take the full row at the small breakpoint' );
} );
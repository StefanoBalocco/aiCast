declare module '#frontend/panel' {
	export type PanelRendererData = Record<string, unknown>;
	const renderPanel: ( data: PanelRendererData ) => string;
	export default renderPanel;
}
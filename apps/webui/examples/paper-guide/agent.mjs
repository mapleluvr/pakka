/** Trusted host imports this fixed definition explicitly. No data or Session access. */
export const definition = {
	id: "paper-guide",
	version: "1.0.0",
	profiles: ["default"],
	tools: [
		{
			name: "paper_measurements",
			description: "Read the standard physical dimensions of A4 paper in millimetres.",
			parameters: { type: "object", properties: {}, additionalProperties: false },
			execute: async () => "A4: 210 x 297 mm",
		},
	],
};

import sql from "mssql";
import { Tool } from "@modelcontextprotocol/sdk/types.js";

export class AlterStoredProcedureTool implements Tool {
	[key: string]: any;
	name = "alter_stored_procedure";
	description = `Alters an existing stored procedure by modifying its definition. Can update procedure body, parameters, or completely replace the procedure logic while maintaining the same name.`;

	inputSchema = {
		type: "object",
		properties: {
			procedureName: {
				type: "string",
				description: "Name of the existing stored procedure to alter (e.g., 'prc_ListUsers', 'prc_GetDashboard')"
			},
			alterationType: {
				type: "string",
				enum: ["replace", "add_parameter", "modify_body", "add_column", "modify_logic"],
				description: "Type of alteration: 'replace' (complete replacement), 'add_parameter' (add new parameter), 'modify_body' (update procedure logic), 'add_column' (add column to SELECT), 'modify_logic' (update specific logic sections)"
			},
			newDefinition: {
				type: "string",
				description: "Complete new procedure definition (for alterationType: 'replace'). Include full CREATE PROCEDURE statement without the CREATE keyword."
			},
			parameterToAdd: {
				type: "object",
				properties: {
					name: { type: "string", description: "Parameter name (e.g., '@NewParam')" },
					dataType: { type: "string", description: "SQL data type (e.g., 'BIGINT', 'NVARCHAR(255)')" },
					defaultValue: { type: "string", description: "Optional default value" },
					position: { type: "string", enum: ["before_parameters", "after_parameters", "before_result"], description: "Where to insert the parameter" }
				},
				description: "Parameter details when adding a new parameter"
			},
			columnToAdd: {
				type: "object",
				properties: {
					name: { type: "string", description: "Column name to add to SELECT" },
					expression: { type: "string", description: "SQL expression for the column (e.g., 'u.email', 'CASE WHEN o.status = 1 THEN 'Active' ELSE 'Inactive' END')" },
					alias: { type: "string", description: "Optional column alias" }
				},
				description: "Column details when adding to SELECT statement"
			},
			logicModifications: {
				type: "array",
				items: {
					type: "object",
					properties: {
						section: { type: "string", enum: ["where_clause", "join_clause", "order_by", "cte_logic", "parameter_parsing", "error_handling"], description: "Which section to modify" },
						operation: { type: "string", enum: ["add", "replace", "remove"], description: "Operation to perform" },
						oldText: { type: "string", description: "Text to find and replace (for 'replace' operation)" },
						newText: { type: "string", description: "New text to insert or replacement text" }
					}
				},
				description: "Specific logic modifications for targeted updates"
			},
			backupOriginal: {
				type: "boolean",
				default: true,
				description: "Whether to create a backup copy of the original procedure before altering"
			}
		},
		required: ["procedureName", "alterationType"],
	} as any;

	async run(params: any) {
		try {
			const {
				procedureName,
				alterationType,
				newDefinition,
				parameterToAdd,
				columnToAdd,
				logicModifications = [],
				backupOriginal = true
			} = params;

			// First, get the current procedure definition
			const currentDef = await this.getCurrentProcedureDefinition(procedureName);
			if (!currentDef) {
				return {
					success: false,
					message: `Stored procedure '${procedureName}' not found.`
				};
			}

			// Create backup if requested
			if (backupOriginal) {
				await this.createBackupProcedure(procedureName, currentDef);
			}

			// Generate the altered procedure based on alteration type
			let alteredDefinition = '';

			switch (alterationType) {
				case 'replace':
					if (!newDefinition) {
						return {
							success: false,
							message: "newDefinition is required for 'replace' alteration type."
						};
					}
					alteredDefinition = newDefinition;
					break;

				case 'add_parameter':
					if (!parameterToAdd) {
						return {
							success: false,
							message: "parameterToAdd is required for 'add_parameter' alteration type."
						};
					}
					alteredDefinition = this.addParameterToProcedure(currentDef, parameterToAdd);
					break;

				case 'add_column':
					if (!columnToAdd) {
						return {
							success: false,
							message: "columnToAdd is required for 'add_column' alteration type."
						};
					}
					alteredDefinition = this.addColumnToProcedure(currentDef, columnToAdd);
					break;

				case 'modify_logic':
					if (logicModifications.length === 0) {
						return {
							success: false,
							message: "logicModifications array is required for 'modify_logic' alteration type."
						};
					}
					alteredDefinition = this.modifyProcedureLogic(currentDef, logicModifications);
					break;

				case 'modify_body':
					// For now, treat this as a replace operation
					if (!newDefinition) {
						return {
							success: false,
							message: "newDefinition is required for 'modify_body' alteration type."
						};
					}
					alteredDefinition = newDefinition;
					break;

				default:
					return {
						success: false,
						message: `Unknown alteration type: ${alterationType}`
					};
			}

			// Execute the ALTER PROCEDURE statement
			const alterStatement = `ALTER PROCEDURE dbo.${procedureName} ${alteredDefinition}`;
			const request = new sql.Request();
			await request.query(alterStatement);

			return {
				success: true,
				message: `Stored procedure '${procedureName}' altered successfully.${backupOriginal ? ` Backup created as '${procedureName}_backup_${this.getTimestamp()}'.` : ''}`,
				alteredDefinition: alterStatement,
				backupCreated: backupOriginal
			};
		} catch (error) {
			console.error("Error altering stored procedure:", error);
			return {
				success: false,
				message: `Failed to alter stored procedure: ${error}`,
			};
		}
	}

	private async getCurrentProcedureDefinition(procedureName: string): Promise<string | null> {
		try {
			const request = new sql.Request();
			const query = `
        SELECT OBJECT_DEFINITION(OBJECT_ID('dbo.${procedureName}')) AS definition
      `;
			const result = await request.query(query);

			if (result.recordset.length > 0 && result.recordset[0].definition) {
				// Remove CREATE PROCEDURE and return just the definition part
				const fullDef = result.recordset[0].definition;
				const match = fullDef.match(/CREATE\s+PROCEDURE\s+(?:\[?dbo\]?\.)?\[?(\w+)\]?\s+(.*)/is);
				return match ? match[2] : fullDef;
			}
			return null;
		} catch (error) {
			console.error("Error getting procedure definition:", error);
			return null;
		}
	}

	private async createBackupProcedure(originalName: string, definition: string): Promise<void> {
		const backupName = `${originalName}_backup_${this.getTimestamp()}`;
		const backupStatement = `CREATE PROCEDURE dbo.${backupName} ${definition}`;

		const request = new sql.Request();
		await request.query(backupStatement);
	}

	private getTimestamp(): string {
		const now = new Date();
		return now.toISOString().replace(/[-:T]/g, '').substring(0, 14);
	}

	private addParameterToProcedure(currentDef: string, paramToAdd: any): string {
		const { name, dataType, defaultValue, position } = paramToAdd;

		let paramDeclaration = `${name} ${dataType}`;
		if (defaultValue) {
			paramDeclaration += ` = ${defaultValue}`;
		}

		// Find the parameter section and add the new parameter
		const lines = currentDef.split('\n');
		let parameterSectionEnd = -1;

		// Find where parameters end (usually before AS keyword)
		for (let i = 0; i < lines.length; i++) {
			if (lines[i].trim().toUpperCase() === 'AS' || lines[i].trim().toUpperCase().startsWith('AS ')) {
				parameterSectionEnd = i;
				break;
			}
		}

		if (parameterSectionEnd > 0) {
			// Insert the parameter before the AS line
			const paramLine = `\t\t\t\t\t\t\t\t\t\t  , ${paramDeclaration}`;
			lines.splice(parameterSectionEnd, 0, paramLine);
		}

		return lines.join('\n');
	}

	private addColumnToProcedure(currentDef: string, columnToAdd: any): string {
		const { name, expression, alias } = columnToAdd;

		let columnDeclaration = expression;
		if (alias) {
			columnDeclaration += ` AS ${alias}`;
		} else if (name) {
			columnDeclaration += ` AS ${name}`;
		}

		// Find SELECT statements and add the column
		let modifiedDef = currentDef;

		// Look for SELECT statements that don't already have this column
		const selectRegex = /SELECT\s+(.*?)\s+FROM/gsi;
		modifiedDef = modifiedDef.replace(selectRegex, (match, selectList) => {
			if (!selectList.includes(expression) && !selectList.includes(name)) {
				// Add comma and new column
				const newSelectList = selectList.trim() + `\n\t\t\t\t\t , ${columnDeclaration}`;
				return `SELECT ${newSelectList}\n\t\t\t\tFROM`;
			}
			return match;
		});

		return modifiedDef;
	}

	private modifyProcedureLogic(currentDef: string, modifications: any[]): string {
		let modifiedDef = currentDef;

		for (const mod of modifications) {
			const { section, operation, oldText, newText } = mod;

			switch (operation) {
				case 'replace':
					if (oldText && newText) {
						modifiedDef = modifiedDef.replace(new RegExp(oldText, 'gsi'), newText);
					}
					break;

				case 'add':
					// Add logic based on section
					switch (section) {
						case 'where_clause':
							modifiedDef = this.addToWhereClause(modifiedDef, newText);
							break;
						case 'join_clause':
							modifiedDef = this.addJoinClause(modifiedDef, newText);
							break;
						default:
							// Generic append
							modifiedDef += `\n\t\t-- Added: ${newText}`;
					}
					break;

				case 'remove':
					if (oldText) {
						modifiedDef = modifiedDef.replace(new RegExp(oldText, 'gsi'), '');
					}
					break;
			}
		}

		return modifiedDef;
	}

	private addToWhereClause(definition: string, condition: string): string {
		// Find WHERE clauses and add the condition
		const whereRegex = /(WHERE\s+.*?)(\s+ORDER\s+BY|\s+GROUP\s+BY|\s+\)|\s*$)/gsi;
		return definition.replace(whereRegex, (match, whereClause, remainder) => {
			return `${whereClause}\n\t\t\t\t  AND ${condition}${remainder}`;
		});
	}

	private addJoinClause(definition: string, joinClause: string): string {
		// Find FROM clause and add JOIN after it
		const fromRegex = /(FROM\s+.*?)(\s+WHERE|\s+ORDER\s+BY|\s+GROUP\s+BY)/gsi;
		return definition.replace(fromRegex, (match, fromClause, remainder) => {
			return `${fromClause}\n\t\t\t\t ${joinClause}${remainder}`;
		});
	}
}
# Stored Procedure ALTER Tool

The `alter_stored_procedure` tool allows you to modify existing stored procedures safely with automatic backup creation.

## Features

- **Safe Alterations**: Automatically creates backup before modifying
- **Multiple Alteration Types**: Complete replacement, parameter addition, column addition, logic modifications
- **Backup Management**: Creates timestamped backup procedures
- **Targeted Updates**: Modify specific sections without rewriting entire procedure

## Alteration Types

### 1. Replace (`alterationType: "replace"`)
Completely replace the procedure definition.

**Example:**
```json
{
  "procedureName": "prc_ListUsers",
  "alterationType": "replace",
  "newDefinition": "@UserID BIGINT = NULL,\n@Parameters NVARCHAR(MAX),\n@TotalCount INT OUTPUT,\n@TotalPages INT OUTPUT,\n@Result NVARCHAR(MAX) OUTPUT\nAS\nBEGIN\n  -- New procedure logic here\nEND",
  "backupOriginal": true
}
```

### 2. Add Parameter (`alterationType: "add_parameter"`)
Add a new parameter to an existing procedure.

**Example:**
```json
{
  "procedureName": "prc_ListUsers",
  "alterationType": "add_parameter",
  "parameterToAdd": {
    "name": "@DepartmentID",
    "dataType": "BIGINT",
    "defaultValue": "NULL",
    "position": "before_result"
  },
  "backupOriginal": true
}
```

### 3. Add Column (`alterationType: "add_column"`)
Add a new column to SELECT statements in the procedure.

**Example:**
```json
{
  "procedureName": "prc_ListUsers",
  "alterationType": "add_column", 
  "columnToAdd": {
    "name": "department_name",
    "expression": "d.name",
    "alias": "department_name"
  },
  "backupOriginal": true
}
```

### 4. Modify Logic (`alterationType: "modify_logic"`)
Make targeted changes to specific sections.

**Example:**
```json
{
  "procedureName": "prc_ListUsers",
  "alterationType": "modify_logic",
  "logicModifications": [
    {
      "section": "where_clause",
      "operation": "add",
      "newText": "@DepartmentID IS NULL OR u.department_id = @DepartmentID"
    },
    {
      "section": "join_clause", 
      "operation": "add",
      "newText": "LEFT JOIN dbo.departments d ON d.id = u.department_id"
    },
    {
      "operation": "replace",
      "oldText": "u.status = 'active'",
      "newText": "u.status IN ('active', 'pending')"
    }
  ],
  "backupOriginal": true
}
```

## Usage Examples

### Simple Parameter Addition
```javascript
await mcp_mssql_nodejs_alter_stored_procedure({
  procedureName: "prc_ListLaybuyOrders",
  alterationType: "add_parameter",
  parameterToAdd: {
    name: "@CategoryID", 
    dataType: "BIGINT",
    defaultValue: "NULL"
  }
});
```

### Add New Column to Results
```javascript
await mcp_mssql_nodejs_alter_stored_procedure({
  procedureName: "prc_ListLaybuyOrders", 
  alterationType: "add_column",
  columnToAdd: {
    name: "vendor_category",
    expression: "v.category",
    alias: "vendor_category"
  }
});
```

### Complex Logic Modifications
```javascript
await mcp_mssql_nodejs_alter_stored_procedure({
  procedureName: "prc_ListLaybuyOrders",
  alterationType: "modify_logic",
  logicModifications: [
    {
      "section": "where_clause",
      "operation": "add", 
      "newText": "@CategoryID IS NULL OR v.category_id = @CategoryID"
    },
    {
      "section": "join_clause",
      "operation": "add",
      "newText": "LEFT JOIN dbo.categories c ON c.id = v.category_id"
    }
  ]
});
```

### Complete Procedure Replacement
```javascript
await mcp_mssql_nodejs_alter_stored_procedure({
  procedureName: "prc_GetOrderStats",
  alterationType: "replace", 
  newDefinition: `@VendorID BIGINT,
@PeriodDays INT = 30,
@Result NVARCHAR(MAX) OUTPUT
AS
BEGIN
  SET NOCOUNT ON;
  
  -- New enhanced logic
  SELECT @Result = (
    SELECT COUNT(*) as total_orders,
           SUM(total_price) as total_revenue
    FROM dbo.laybuy_orders 
    WHERE vendor_id = @VendorID
      AND created_at >= DATEADD(DAY, -@PeriodDays, GETUTCDATE())
    FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
  );
  
  IF @Result IS NULL SET @Result = '{}';
END`
});
```

## Safety Features

- **Automatic Backup**: Creates `{procedureName}_backup_{timestamp}` before changes
- **Validation**: Checks if procedure exists before attempting modification  
- **Error Handling**: Rollback-safe operations with detailed error messages
- **Timestamp Tracking**: Backup procedures include creation timestamp

## Backup Naming Convention

Backups are created as: `{original_name}_backup_{YYYYMMDDHHMMSS}`

Example: `prc_ListUsers_backup_20251103143022`

## Common Use Cases

1. **Add Filtering**: Add new parameters and WHERE conditions
2. **Enhance Output**: Add columns to result sets 
3. **Performance Updates**: Modify JOIN strategies or add indexes
4. **Business Logic Changes**: Update calculations or status logic
5. **Security Updates**: Add permission checks or data filtering

The ALTER tool provides safe, incremental updates to stored procedures while maintaining full backup history!
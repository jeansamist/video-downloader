use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("downloads", |table| {
            table.id();
            table.string("owner").length(64);
            table.text("source_url");
            table.string("title").length(500);
            table.text("thumbnail").nullable();
            table.string("extractor").nullable();
            table.double("duration").nullable();
            table.string("format_label");
            table.string("format_ext").length(16);
            table.json("format");
            table.string("status").length(16).default("queued");
            table.big_integer("downloaded_bytes").default(0);
            table.big_integer("total_bytes").nullable();
            table.big_integer("speed").nullable();
            table.string("engine").length(32).nullable();
            table.text("file_path").nullable();
            table.string("file_name").length(255).nullable();
            table.big_integer("file_size").nullable();
            table.text("error").nullable();
            table.timestamp("completed_at").nullable();
            table.timestamps();

            table.index(["owner", "created_at"]);
        })
        .await
}

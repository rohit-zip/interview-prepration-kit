package inventory.model;

import java.util.Objects;

/** A sellable item. lowStockThreshold: at or below this many available units the SKU shows up in the low-stock report. */
public record Product(String sku, String name, int lowStockThreshold) {
    public Product {
        Objects.requireNonNull(sku, "sku");
        Objects.requireNonNull(name, "name");
        if (sku.isBlank()) throw new IllegalArgumentException("sku must not be blank");
        if (lowStockThreshold < 0) throw new IllegalArgumentException("lowStockThreshold must be >= 0");
    }
}

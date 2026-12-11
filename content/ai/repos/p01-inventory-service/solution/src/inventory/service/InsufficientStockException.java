package inventory.service;

public final class InsufficientStockException extends RuntimeException {
    public InsufficientStockException(String sku, int requested, int available) {
        super("Cannot reserve " + requested + " of " + sku + ": only " + available + " available");
    }
}

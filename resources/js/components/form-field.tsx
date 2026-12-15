import { Checkbox } from '@/components/ui/checkbox';
import {
    Combobox,
    ComboboxChip,
    ComboboxChips,
    ComboboxChipsInput,
    ComboboxContent,
    ComboboxEmpty,
    ComboboxInput,
    ComboboxItem,
    ComboboxList,
    ComboboxValue,
    useComboboxAnchor,
} from '@/components/ui/combobox';
import {
    Field,
    FieldContent,
    FieldDescription,
    FieldLabel,
    FieldLegend,
    FieldSet,
    FieldTitle,
} from '@/components/ui/field';
import { RevealError } from '@/components/reveal';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useFormDisplay } from '@/hooks/use-app-form';
import { REGEXP_ONLY_DIGITS } from 'input-otp';
import { EyeIcon, EyeOffIcon } from 'lucide-react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { useController, useFormContext, type ControllerRenderProps } from 'react-hook-form';

const choiceColumns = { 1: undefined, 2: 'sm:grid-cols-2', 3: 'md:grid-cols-3' } as const;

/** Every control `FormField` knows how to render. */
type FormFieldType = 'text' | 'email' | 'password' | 'textarea' | 'checkbox' | 'switch' | 'otp' | 'select' | 'choice';

interface FormFieldOption {
    value: string;
    label: string;
    description?: string;
}

interface FormFieldProps {
    /** Path in the form values. */
    name: string;
    /** Decides the control. Defaults to a plain text input. */
    type?: FormFieldType;
    label?: ReactNode;
    /** Sits at the end of the label row — a "Forgot it?" link, say. */
    labelAction?: ReactNode;
    /** Helper text under the control. */
    description?: ReactNode;
    placeholder?: string;
    disabled?: boolean;
    /** `select` and `choice` only. */
    options?: FormFieldOption[];
    /** `select` only: pick several, shown as chips. */
    multiple?: boolean;
    /** `choice` only: lay the options side by side from this many columns on wider screens. */
    columns?: keyof typeof choiceColumns;
    /** `otp` only: how many characters the code has. */
    length?: number;
    /** Passed straight to the underlying `Input` (autocomplete, length…). */
    inputProps?: Partial<ComponentProps<typeof Input>>;
    /** Rendered between the control and the helper — a strength meter, say. */
    children?: ReactNode;
    className?: string;
}

/**
 * A label, the right control for `type`, and the error underneath — bound to
 * the surrounding `Form` by `name`. Pages never touch the controls directly.
 */
const FormField = ({
    name,
    type = 'text',
    label,
    labelAction,
    description,
    placeholder,
    disabled,
    options = [],
    multiple,
    columns = 1,
    length = 6,
    inputProps,
    children,
    className,
}: FormFieldProps) => {
    const { control } = useFormContext();
    const display = useFormDisplay();
    const { field, fieldState } = useController({ name, control, disabled });

    const invalid = Boolean(fieldState.error);
    // The border always reacts; the message only when the form displays errors
    // at the field.
    const message = display === 'input' ? fieldState.error?.message : undefined;
    const id = `field-${name}`;
    const helper = description ? <FieldDescription>{description}</FieldDescription> : null;

    if (type === 'checkbox' || type === 'switch') {
        const Toggle = type === 'checkbox' ? Checkbox : Switch;
        const toggle = (
            <Toggle
                id={id}
                name={field.name}
                checked={Boolean(field.value)}
                onCheckedChange={field.onChange}
                onBlur={field.onBlur}
                disabled={field.disabled}
                aria-invalid={invalid}
            />
        );

        return (
            <Field orientation="horizontal" data-invalid={invalid} className={className}>
                {type === 'checkbox' ? toggle : null}
                <FieldContent>
                    <FieldLabel htmlFor={id} className={type === 'checkbox' ? 'font-normal' : undefined}>
                        {label}
                    </FieldLabel>
                    {helper}
                    <RevealError message={message} offset="-mt-1" />
                </FieldContent>
                {type === 'switch' ? toggle : null}
            </Field>
        );
    }

    if (type === 'choice') {
        return (
            <FieldSet data-invalid={invalid} className={className}>
                {label ? <FieldLegend variant="label">{label}</FieldLegend> : null}
                {helper}
                <RadioGroup
                    name={field.name}
                    value={(field.value as string | undefined) ?? ''}
                    onValueChange={field.onChange}
                    disabled={field.disabled}
                    aria-invalid={invalid}
                    className={choiceColumns[columns]}
                >
                    {options.map((option) => (
                        <FieldLabel key={option.value} htmlFor={`${id}-${option.value}`}>
                            <Field orientation="horizontal">
                                <FieldContent>
                                    <FieldTitle>{option.label}</FieldTitle>
                                    {option.description ? (
                                        <FieldDescription>{option.description}</FieldDescription>
                                    ) : null}
                                </FieldContent>
                                <RadioGroupItem id={`${id}-${option.value}`} value={option.value} />
                            </Field>
                        </FieldLabel>
                    ))}
                </RadioGroup>
                <RevealError message={message} offset="-mt-3" />
            </FieldSet>
        );
    }

    return (
        <Field data-invalid={invalid} className={className}>
            {label || labelAction ? (
                <div className="flex items-center justify-between gap-2">
                    {label ? <FieldLabel htmlFor={id}>{label}</FieldLabel> : null}
                    {labelAction ? <span className="text-sm">{labelAction}</span> : null}
                </div>
            ) : null}
            <Control
                type={type}
                id={id}
                field={field}
                invalid={invalid}
                placeholder={placeholder}
                options={options}
                multiple={multiple}
                length={length}
                inputProps={inputProps}
            />
            {children}
            {helper}
            <RevealError message={message} offset="-mt-3" />
        </Field>
    );
};

interface ControlProps {
    type: FormFieldType;
    id: string;
    field: ControllerRenderProps;
    invalid: boolean;
    placeholder?: string;
    options: FormFieldOption[];
    multiple?: boolean;
    length: number;
    inputProps?: Partial<ComponentProps<typeof Input>>;
}

const Control = ({ type, id, field, invalid, placeholder, options, multiple, length, inputProps }: ControlProps) => {
    const text = (field.value as string | undefined) ?? '';

    switch (type) {
        case 'password':
            return (
                <PasswordInput
                    {...inputProps}
                    {...field}
                    id={id}
                    value={text}
                    placeholder={placeholder}
                    aria-invalid={invalid}
                />
            );
        case 'textarea':
            return <Textarea {...field} id={id} value={text} placeholder={placeholder} aria-invalid={invalid} />;
        case 'otp':
            return (
                <InputOTP
                    id={id}
                    name={field.name}
                    value={text}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    disabled={field.disabled}
                    maxLength={length}
                    pattern={REGEXP_ONLY_DIGITS}
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    aria-invalid={invalid}
                >
                    <InputOTPGroup className="gap-2">
                        {Array.from({ length }, (_, index) => (
                            <InputOTPSlot
                                key={index}
                                index={index}
                                aria-invalid={invalid}
                                className="size-11 rounded-xl border text-lg first:rounded-xl last:rounded-xl"
                            />
                        ))}
                    </InputOTPGroup>
                </InputOTP>
            );
        case 'select':
            return multiple ? (
                <MultiSelect id={id} field={field} invalid={invalid} placeholder={placeholder} options={options} />
            ) : (
                <SingleSelect id={id} field={field} invalid={invalid} placeholder={placeholder} options={options} />
            );
        default:
            return (
                <Input
                    {...inputProps}
                    {...field}
                    id={id}
                    type={type}
                    value={text}
                    placeholder={placeholder}
                    aria-invalid={invalid}
                />
            );
    }
};

/** A password input with an eye to reveal what was typed. */
const PasswordInput = (props: Omit<ComponentProps<typeof InputGroupInput>, 'type'>) => {
    const [visible, setVisible] = useState(false);

    return (
        <InputGroup>
            <InputGroupInput {...props} type={visible ? 'text' : 'password'} />
            <InputGroupAddon align="inline-end">
                <InputGroupButton
                    size="icon-xs"
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    aria-pressed={visible}
                    onClick={() => setVisible((shown) => !shown)}
                >
                    {visible ? <EyeOffIcon /> : <EyeIcon />}
                </InputGroupButton>
            </InputGroupAddon>
        </InputGroup>
    );
};

type SelectProps = Pick<ControlProps, 'id' | 'field' | 'invalid' | 'placeholder' | 'options'>;

const useOptionLabels = (options: FormFieldOption[]) => {
    const labelOf = (value: string) => options.find((option) => option.value === value)?.label ?? value;
    const item = (value: string) => {
        const option = options.find((candidate) => candidate.value === value);

        return (
            <ComboboxItem key={value} value={value}>
                {option?.label ?? value}
                {option?.description ? (
                    <span className="ml-auto text-xs text-muted-foreground">{option.description}</span>
                ) : null}
            </ComboboxItem>
        );
    };

    return { values: options.map((option) => option.value), labelOf, item };
};

/** A searchable single choice. */
const SingleSelect = ({ id, field, invalid, placeholder, options }: SelectProps) => {
    const { values, labelOf, item } = useOptionLabels(options);

    return (
        <Combobox
            items={values}
            value={(field.value as string | undefined) || null}
            onValueChange={(value) => field.onChange(value ?? '')}
            itemToStringLabel={labelOf}
            disabled={field.disabled}
        >
            <ComboboxInput
                id={id}
                className="w-full"
                placeholder={placeholder}
                onBlur={field.onBlur}
                aria-invalid={invalid}
            />
            <ComboboxContent>
                <ComboboxEmpty>No match.</ComboboxEmpty>
                <ComboboxList>{item}</ComboboxList>
            </ComboboxContent>
        </Combobox>
    );
};

/** A searchable multiple choice, picked values shown as chips. */
const MultiSelect = ({ id, field, invalid, placeholder, options }: SelectProps) => {
    const anchor = useComboboxAnchor();
    const { values, labelOf, item } = useOptionLabels(options);

    return (
        <Combobox
            multiple
            items={values}
            value={(field.value as string[] | undefined) ?? []}
            onValueChange={field.onChange}
            itemToStringLabel={labelOf}
            disabled={field.disabled}
        >
            <ComboboxChips ref={anchor}>
                <ComboboxValue>
                    {(picked: string[]) => (
                        <>
                            {picked.map((value) => (
                                <ComboboxChip key={value}>{labelOf(value)}</ComboboxChip>
                            ))}
                            <ComboboxChipsInput
                                id={id}
                                placeholder={picked.length ? undefined : placeholder}
                                onBlur={field.onBlur}
                                aria-invalid={invalid}
                            />
                        </>
                    )}
                </ComboboxValue>
            </ComboboxChips>
            <ComboboxContent anchor={anchor}>
                <ComboboxEmpty>No match.</ComboboxEmpty>
                <ComboboxList>{item}</ComboboxList>
            </ComboboxContent>
        </Combobox>
    );
};

export { FormField };
export type { FormFieldOption, FormFieldProps, FormFieldType };
